import { db } from '@op/db/client';
import {
  moderationFlags,
  posts,
  processInstances,
  profiles,
  proposals,
  users,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { defineVerb } from './verbs/types';
import type { ContentFlaggedSnapshot } from './views';

type ContentFlaggedPayload = z.infer<typeof Events.contentFlagged.schema>;

const EXCERPT_LENGTH = 280;

const STANDING_FLAG_STATUSES = new Set(['flagged', 'confirmed']);

const contentFlaggedContextSchema = z.object({
  author: profileRefSchema,
  flagStatus: z.string(),
  contentType: z.enum(['post', 'comment', 'proposal', 'account']),
  label: z.string().nullable(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string().nullable(),
});

type ContentFlaggedContext = z.infer<typeof contentFlaggedContextSchema>;

type FlaggedItem = Omit<ContentFlaggedContext, 'flagStatus'>;

const authorProfile = alias(profiles, 'author_profile');
const decisionProfile = alias(profiles, 'decision_profile');

const toAuthor = (id: string | null, type: string | null) =>
  id && type ? profileRefSchema.parse({ id, type }) : null;

const getFlaggedPost = async (itemId: string): Promise<FlaggedItem | null> => {
  const [row] = await db
    .select({
      content: posts.content,
      parentPostId: posts.parentPostId,
      authorId: authorProfile.id,
      authorType: authorProfile.type,
    })
    .from(posts)
    .leftJoin(authorProfile, eq(authorProfile.id, posts.profileId))
    .where(eq(posts.id, itemId))
    .limit(1);
  const author = toAuthor(row?.authorId ?? null, row?.authorType ?? null);
  if (!row || !author) {
    return null;
  }
  return {
    author,
    contentType: row.parentPostId ? 'comment' : 'post',
    label: (row.content ?? '').slice(0, EXCERPT_LENGTH) || null,
    decisionSlug: null,
    proposalProfileId: null,
  };
};

const getFlaggedProposal = async (
  itemId: string,
): Promise<FlaggedItem | null> => {
  const [row] = await db
    .select({
      proposalProfileId: proposals.profileId,
      moderationDetachedAt: proposals.moderationDetachedAt,
      title: profiles.name,
      decisionSlug: decisionProfile.slug,
      authorId: authorProfile.id,
      authorType: authorProfile.type,
    })
    .from(proposals)
    .innerJoin(profiles, eq(profiles.id, proposals.profileId))
    .leftJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .leftJoin(
      decisionProfile,
      eq(decisionProfile.id, processInstances.profileId),
    )
    .leftJoin(
      authorProfile,
      eq(authorProfile.id, proposals.submittedByProfileId),
    )
    .where(eq(proposals.id, itemId))
    .limit(1);
  const author = toAuthor(row?.authorId ?? null, row?.authorType ?? null);
  if (!row || !author) {
    return null;
  }
  // A taken-down proposal is unreachable even for its author, so the row
  // gets no link.
  const isDetached = row.moderationDetachedAt !== null;
  return {
    author,
    contentType: 'proposal',
    label: row.title,
    decisionSlug: isDetached ? null : row.decisionSlug,
    proposalProfileId: isDetached ? null : row.proposalProfileId,
  };
};

const getFlaggedAccount = async (
  itemId: string,
): Promise<FlaggedItem | null> => {
  const [row] = await db
    .select({ authorId: authorProfile.id, authorType: authorProfile.type })
    .from(users)
    .leftJoin(authorProfile, eq(authorProfile.id, users.profileId))
    .where(eq(users.id, itemId))
    .limit(1);
  const author = toAuthor(row?.authorId ?? null, row?.authorType ?? null);
  if (!author) {
    return null;
  }
  return {
    author,
    contentType: 'account',
    label: null,
    decisionSlug: null,
    proposalProfileId: null,
  };
};

const getFlaggedItem = ({
  itemType,
  itemId,
}: ContentFlaggedPayload): Promise<FlaggedItem | null> => {
  switch (itemType) {
    case 'post':
      return getFlaggedPost(itemId);
    case 'proposal':
      return getFlaggedProposal(itemId);
    case 'user':
      return getFlaggedAccount(itemId);
  }
};

const getContentFlaggedContext = async (
  payload: ContentFlaggedPayload,
): Promise<ContentFlaggedContext | null> => {
  const [[flag], item] = await Promise.all([
    db
      .select({ status: moderationFlags.status })
      .from(moderationFlags)
      .where(eq(moderationFlags.id, payload.moderationFlagId))
      .limit(1),
    getFlaggedItem(payload),
  ]);
  if (!flag || !item) {
    return null;
  }
  return { ...item, flagStatus: flag.status };
};

// Moderation alerts are an operational duty, not a subscription: the row is
// written whatever the author's preferences say.
export const contentFlaggedVerb = defineVerb({
  verb: Events.contentFlagged.name,
  load: getContentFlaggedContext,
  contextSchema: contentFlaggedContextSchema,
  buildActivity: (context, { moderationFlagId }) => ({
    actorId: null,
    objectType: 'moderationFlag',
    objectId: moderationFlagId,
    targetType: null,
    targetId: null,
    snapshot: {
      contentType: context.contentType,
      label: context.label,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
    } satisfies ContentFlaggedSnapshot,
  }),
  skip: ({ flagStatus }) =>
    STANDING_FLAG_STATUSES.has(flagStatus)
      ? null
      : 'Flag no longer stands; no notification',
  resolveRecipients: async ({ author }) =>
    (await listProfileRecipients(author)).map(({ authUserId }) => ({
      authUserId,
      category: 'processUpdates',
      actionRequired: false,
    })),
  messages: {
    gone: 'Flagged item or its author is gone; nothing recorded',
    suppressed: 'Flag is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
