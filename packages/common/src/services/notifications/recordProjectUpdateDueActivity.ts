import { db } from '@op/db/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { projectLastUpdatedAt } from '../projects/listProjects';
import {
  currentProjectStatus,
  parseProjectStatus,
} from '../projects/projectStatus';
import { liveStewardLinkFilter } from '../projects/stewardLinks';
import { isProjectOwingUpdates } from '../projects/utils';
import { defineVerb } from './verbs/types';
import { PROJECT_UPDATE_DUE, type ProjectUpdateDueSnapshot } from './views';

interface ProjectUpdateDuePayload {
  projectId: string;
  dueOn: string;
}

const projectUpdateDueContextSchema = z.object({
  projectProfileId: z.string(),
  projectName: z.string(),
  projectSlug: z.string(),
  lastUpdatedAt: z.string().nullable(),
});

type ProjectUpdateDueContext = z.infer<typeof projectUpdateDueContextSchema>;

/** Null unless the update is still due on `dueOn`: a post or a new cadence before the run moves it. */
export const getProjectUpdateDueContext = async ({
  projectId,
  dueOn,
}: ProjectUpdateDuePayload): Promise<ProjectUpdateDueContext | null> => {
  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { profileId: true, nextUpdateDueOn: true },
    with: { profile: { columns: { name: true, slug: true } } },
    extras: {
      status: (table) =>
        currentProjectStatus({
          profileId: table.profileId,
          processInstanceId: table.processInstanceId,
        }).as('status'),
      lastUpdatedAt: (table) =>
        projectLastUpdatedAt(table.profileId).as('last_updated_at'),
    },
  });

  if (
    !project ||
    project.nextUpdateDueOn !== dueOn ||
    !isProjectOwingUpdates(parseProjectStatus(project.status).kind)
  ) {
    return null;
  }

  return {
    projectProfileId: project.profileId,
    projectName: project.profile.name,
    projectSlug: project.profile.slug,
    lastUpdatedAt: project.lastUpdatedAt,
  };
};

/**
 * The activity key of one reminder: a UUID made from the project and the due
 * date, so a second event for the same date records nothing new.
 */
export const getProjectUpdateDueIdempotencyKey = ({
  projectId,
  dueOn,
}: ProjectUpdateDuePayload): string => {
  const hex = createHash('sha256')
    .update(`${PROJECT_UPDATE_DUE}:${projectId}:${dueOn}`)
    .digest('hex');

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
};

export const projectUpdateDueVerb = defineVerb({
  verb: PROJECT_UPDATE_DUE,
  load: getProjectUpdateDueContext,
  contextSchema: projectUpdateDueContextSchema,
  buildActivity: (context, { projectId, dueOn }) => ({
    actorId: null,
    objectType: 'project',
    objectId: projectId,
    targetType: null,
    targetId: null,
    snapshot: {
      projectName: context.projectName,
      projectSlug: context.projectSlug,
      dueOn,
      lastUpdatedAt: context.lastUpdatedAt,
    } satisfies ProjectUpdateDueSnapshot,
  }),
  resolveRecipients: async ({ projectProfileId }) => {
    const stewards = await db.query.profileStewards.findMany({
      where: {
        profileId: projectProfileId,
        acceptedAt: { isNotNull: true },
        ...liveStewardLinkFilter,
      },
      columns: { stewardProfileId: true },
    });

    if (stewards.length === 0) {
      return [];
    }

    const members = await db.query.organizationUsers.findMany({
      where: {
        organization: {
          profileId: {
            in: stewards.map(({ stewardProfileId }) => stewardProfileId),
          },
        },
      },
      columns: { authUserId: true },
    });

    return [...new Set(members.map(({ authUserId }) => authUserId))].map(
      (authUserId) => ({
        authUserId,
        category: 'thingsYouFollow' as const,
        actionRequired: false,
      }),
    );
  },
  messages: {
    gone: 'Update is no longer due on this day; nothing recorded',
    suppressed: 'Update reminder is suppressed; no notification',
    noRecipients: 'No steward members to remind',
  },
});
