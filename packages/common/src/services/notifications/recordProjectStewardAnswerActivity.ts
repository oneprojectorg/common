import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';
import { Events } from '@op/events';
import { z } from 'zod';

import { listOrganizationProfileRecipients } from '../email/recipients';
import { liveStewardLinkFilter } from '../projects/stewardLinks';
import { type NotificationVerb, defineVerb } from './verbs/types';
import type { ProjectStewardAnswerSnapshot } from './views';

interface ProjectStewardAnswerPayload {
  stewardLinkId: string;
  projectProfileId: string;
  stewardProfileId: string;
  actorAuthUserId: string;
}

const projectStewardAnswerContextSchema = z.object({
  /** The acting profile of the person who accepted or declined. */
  actorProfileId: z.string().nullable(),
  projectProfileId: z.string(),
  stewardProfileId: z.string(),
  organizationName: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
});

type ProjectStewardAnswerContext = z.infer<
  typeof projectStewardAnswerContextSchema
>;

/** Null unless the link is still accepted, so nobody hears about a link that is gone. */
const getProjectStewardAcceptedContext = async ({
  stewardLinkId,
}: ProjectStewardAnswerPayload): Promise<ProjectStewardAnswerContext | null> => {
  const link = await getStewardLink(stewardLinkId);

  if (!link || !link.acceptedAt || link.deletedAt) {
    return null;
  }

  return toAnswerContext({ link, actorProfileId: link.acceptedByProfileId });
};

/** Null unless the link was removed while it was pending. */
const getProjectStewardDeclinedContext = async ({
  stewardLinkId,
}: ProjectStewardAnswerPayload): Promise<ProjectStewardAnswerContext | null> => {
  const link = await getStewardLink(stewardLinkId);

  if (!link || link.acceptedAt || !link.deletedAt) {
    return null;
  }

  return toAnswerContext({ link, actorProfileId: link.deletedByProfileId });
};

/**
 * The Admins of the project's other accepted steward organizations: the side
 * that asked. The organization that answered and the person who answered do
 * not hear about it.
 */
const listAskingStewardRecipients = async ({
  projectProfileId,
  answeringStewardProfileId,
  actorAuthUserId,
}: {
  projectProfileId: string;
  answeringStewardProfileId: string;
  actorAuthUserId: string;
}) => {
  const stewards = await db.query.profileStewards.findMany({
    where: {
      profileId: projectProfileId,
      stewardProfileId: { ne: answeringStewardProfileId },
      acceptedAt: { isNotNull: true },
      ...liveStewardLinkFilter,
    },
    columns: { stewardProfileId: true },
  });

  const admins = await Promise.all(
    stewards.map(({ stewardProfileId }) =>
      listOrganizationProfileRecipients(stewardProfileId),
    ),
  );

  const authUserIds = new Set(
    admins.flat().map(({ authUserId }) => authUserId),
  );
  authUserIds.delete(actorAuthUserId);

  return [...authUserIds];
};

export const projectStewardAcceptedVerb = defineAnswerVerb({
  verb: Events.projectStewardAccepted.name,
  load: getProjectStewardAcceptedContext,
  gone: 'Steward link is no longer accepted; nothing recorded',
});

export const projectStewardDeclinedVerb = defineAnswerVerb({
  verb: Events.projectStewardDeclined.name,
  load: getProjectStewardDeclinedContext,
  gone: 'Steward link was not declined; nothing recorded',
});

function defineAnswerVerb({
  verb,
  load,
  gone,
}: {
  verb: string;
  load: NotificationVerb<
    ProjectStewardAnswerPayload,
    ProjectStewardAnswerContext
  >['load'];
  gone: string;
}) {
  return defineVerb({
    verb,
    load,
    contextSchema: projectStewardAnswerContextSchema,
    buildActivity: (context) => ({
      actorId: context.actorProfileId,
      objectType: 'profile',
      objectId: context.stewardProfileId,
      targetType: 'profile',
      targetId: context.projectProfileId,
      snapshot: {
        organizationName: context.organizationName,
        projectName: context.projectName,
        projectSlug: context.projectSlug,
      } satisfies ProjectStewardAnswerSnapshot,
    }),
    resolveRecipients: async (
      { projectProfileId, stewardProfileId },
      { actorAuthUserId },
    ) => {
      const authUserIds = await listAskingStewardRecipients({
        projectProfileId,
        answeringStewardProfileId: stewardProfileId,
        actorAuthUserId,
      });

      return authUserIds.map((authUserId) => ({
        authUserId,
        category: 'relationshipRequests' as const,
        actionRequired: false,
      }));
    },
    messages: {
      gone,
      suppressed: 'Steward answer is suppressed; no notification',
      noRecipients: 'No Admins of the asking stewards to notify',
    },
  });
}

const getStewardLink = (stewardLinkId: string) =>
  db.query.profileStewards.findFirst({
    where: { id: stewardLinkId },
    columns: {
      profileId: true,
      stewardProfileId: true,
      acceptedAt: true,
      deletedAt: true,
      acceptedByProfileId: true,
      deletedByProfileId: true,
    },
    with: {
      profile: { columns: { type: true, name: true, slug: true } },
      stewardProfile: { columns: { name: true } },
    },
  });

const toAnswerContext = ({
  link,
  actorProfileId,
}: {
  link: NonNullable<Awaited<ReturnType<typeof getStewardLink>>>;
  actorProfileId: string | null;
}): ProjectStewardAnswerContext | null => {
  if (link.profile.type !== EntityType.PROJECT) {
    return null;
  }

  return {
    actorProfileId,
    projectProfileId: link.profileId,
    stewardProfileId: link.stewardProfileId,
    organizationName: link.stewardProfile.name,
    projectName: link.profile.name,
    projectSlug: link.profile.slug,
  };
};
