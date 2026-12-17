import { db } from '@op/db/client';
import { type Activity, posts, profiles } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  getProposalPseudonyms,
  proposalPseudonymKey,
} from '../decision/getProcessPseudonymIndex';
import { listProfileRecipients } from '../email/recipients';
import { hasActiveModerationFlag } from '../moderation/moderationVisibility';
import { recordVerbActivity } from './recordActivity';
import { defineVerb } from './verbs/types';
import type { ProposalCommentSnapshot } from './views';

const EXCERPT_LENGTH = 280;

export interface RecordProposalCommentActivityInput {
  idempotencyKey: string;
  postId: string;
  proposalId: string;
  authorProfileId: string;
}

const proposalCommentContextSchema = z.object({
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  commenterName: z.string(),
  participantNumber: z.number().int().nullable(),
  commentContent: z.string(),
  submittedByProfileId: z.string().nullable(),
  submittedBy: z
    .object({ id: z.string(), type: z.string(), name: z.string() })
    .nullable(),
});

export type ProposalCommentActivityContext = z.infer<
  typeof proposalCommentContextSchema
>;

export interface GetProposalCommentContextInput {
  postId: string;
  proposalId: string;
  authorProfileId: string;
}

export const getProposalCommentContext = async ({
  postId,
  proposalId,
  authorProfileId,
}: GetProposalCommentContextInput): Promise<ProposalCommentActivityContext | null> => {
  const [proposal, commenter, comment] = await Promise.all([
    db.query.proposals.findFirst({
      where: { id: proposalId },
      with: {
        profile: true,
        submittedBy: true,
        processInstance: { with: { profile: true } },
      },
    }),
    db
      .select({ name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, authorProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({ content: posts.content })
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!proposal || !proposal.profile || !commenter || !comment) {
    return null;
  }

  const pseudonyms = await getProposalPseudonyms({
    pairs: [
      { proposalProfileId: proposal.profileId, profileId: authorProfileId },
    ],
  });
  const participantNumber =
    pseudonyms.get(proposalPseudonymKey(proposal.profileId, authorProfileId)) ??
    null;

  return {
    proposalTitle: proposal.profile.name ?? 'Proposal',
    processName: proposal.processInstance?.name ?? 'Untitled process',
    decisionSlug: proposal.processInstance?.profile?.slug ?? null,
    proposalProfileId: proposal.profileId,
    commenterName: participantNumber === null ? commenter.name : '',
    participantNumber,
    commentContent: comment.content ?? '',
    submittedByProfileId: proposal.submittedByProfileId,
    submittedBy: proposal.submittedBy
      ? {
          id: proposal.submittedBy.id,
          type: proposal.submittedBy.type,
          name: proposal.submittedBy.name,
        }
      : null,
  };
};

export const proposalCommentPostedVerb = defineVerb({
  verb: Events.proposalCommentPosted.name,
  load: (payload: GetProposalCommentContextInput) =>
    getProposalCommentContext(payload),
  contextSchema: proposalCommentContextSchema,
  buildActivity: (context, { postId, proposalId, authorProfileId }) => ({
    actorId: authorProfileId,
    objectType: 'post',
    objectId: postId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      commenterName: context.commenterName,
      participantNumber: context.participantNumber,
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      commentExcerpt: context.commentContent.slice(0, EXCERPT_LENGTH),
    } satisfies ProposalCommentSnapshot,
  }),
  skip: (context, { authorProfileId }) =>
    !context.submittedBy || context.submittedByProfileId === authorProfileId
      ? 'Commenter is the proposal author; no notification'
      : null,
  isSuppressed: ({ postId }) => hasActiveModerationFlag('post', postId),
  resolveRecipients: async ({ submittedBy }) => {
    if (!submittedBy) {
      return [];
    }
    const recipients = await listProfileRecipients(submittedBy);
    return recipients.map(({ authUserId }) => ({
      authUserId,
      category: 'proposalsAndComments' as const,
      actionRequired: false,
    }));
  },
  messages: {
    gone: 'Comment context is gone; nothing recorded',
    suppressed: 'Moderation hides the comment; no notification',
    noRecipients: 'No recipients',
  },
});

export const recordProposalCommentActivity = ({
  idempotencyKey,
  ...payload
}: RecordProposalCommentActivityInput): Promise<{
  activity: Activity;
  context: ProposalCommentActivityContext;
} | null> =>
  recordVerbActivity({
    definition: proposalCommentPostedVerb,
    payload,
    idempotencyKey,
  });
