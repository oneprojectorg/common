import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';
import { Events } from '@op/events';
import { z } from 'zod';

import {
  type EmailRecipient,
  listOrganizationProfileRecipients,
} from '../email/recipients';
import { liveStewardLinkFilter } from '../projects/stewardLinks';
import { defineVerb } from './verbs/types';
import type { ProjectStewardAskedSnapshot } from './views';

interface ProjectStewardAskedPayload {
  projectProfileId: string;
  stewardProfileId: string;
  actorAuthUserId: string;
}

const projectStewardAskedContextSchema = z.object({
  askerProfileId: z.string().nullable(),
  askerName: z.string(),
  organizationName: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
});

type ProjectStewardAskedContext = z.infer<
  typeof projectStewardAskedContextSchema
>;

/** Null once the ask is answered or withdrawn, so nobody hears about it. */
export const getProjectStewardAskedContext = async ({
  projectProfileId,
  stewardProfileId,
  actorAuthUserId,
}: ProjectStewardAskedPayload): Promise<ProjectStewardAskedContext | null> => {
  const [link, asker] = await Promise.all([
    db.query.profileStewards.findFirst({
      where: {
        profileId: projectProfileId,
        stewardProfileId,
        ...liveStewardLinkFilter,
      },
      columns: { acceptedAt: true },
      with: {
        profile: { columns: { type: true, name: true, slug: true } },
        stewardProfile: { columns: { name: true } },
      },
    }),
    db.query.users.findFirst({
      where: { authUserId: actorAuthUserId },
      columns: { name: true },
      with: { profile: { columns: { id: true, name: true } } },
    }),
  ]);

  if (!link || link.acceptedAt || link.profile.type !== EntityType.PROJECT) {
    return null;
  }

  return {
    askerProfileId: asker?.profile?.id ?? null,
    askerName: asker?.profile?.name ?? asker?.name ?? '',
    organizationName: link.stewardProfile.name,
    projectName: link.profile.name,
    projectSlug: link.profile.slug,
  };
};

/** The Admins of the asked organization, without the person who asked. */
export const listProjectStewardAskRecipients = async ({
  stewardProfileId,
  actorAuthUserId,
}: {
  stewardProfileId: string;
  actorAuthUserId: string;
}): Promise<Array<EmailRecipient>> => {
  const admins = await listOrganizationProfileRecipients(stewardProfileId);

  return admins.filter(({ authUserId }) => authUserId !== actorAuthUserId);
};

export const projectStewardAskedVerb = defineVerb({
  verb: Events.projectStewardAsked.name,
  load: getProjectStewardAskedContext,
  contextSchema: projectStewardAskedContextSchema,
  buildActivity: (context, { projectProfileId, stewardProfileId }) => ({
    actorId: context.askerProfileId,
    objectType: 'profile',
    objectId: stewardProfileId,
    targetType: 'profile',
    targetId: projectProfileId,
    snapshot: {
      askerName: context.askerName,
      organizationName: context.organizationName,
      projectName: context.projectName,
      projectSlug: context.projectSlug,
    } satisfies ProjectStewardAskedSnapshot,
  }),
  resolveRecipients: async (
    _context,
    { stewardProfileId, actorAuthUserId },
  ) => {
    const admins = await listProjectStewardAskRecipients({
      stewardProfileId,
      actorAuthUserId,
    });

    return admins.map(({ authUserId }) => ({
      authUserId,
      category: 'relationshipRequests' as const,
      actionRequired: true,
    }));
  },
  messages: {
    gone: 'Steward ask is answered or gone; nothing recorded',
    suppressed: 'Steward ask is suppressed; no notification',
    noRecipients: 'No Admins of the asked organization to notify',
  },
});
