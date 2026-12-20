import { db } from '@op/db/client';
import { checkPermission, permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { getProjectPhases } from './getProjectPhases';
import {
  getActingForStewardProfileIds,
  getProjectAccessRoles,
  getUpdateAuthorProfileIds,
} from './projectAuth';
import { getFirstProjectPhaseId, resolveProjectStatus } from './projectPhases';
import {
  type ProjectProposal,
  getProjectProposals,
} from './projectProposalLinks';
import {
  type Project,
  type ProjectSteward,
  getProjectRow,
} from './projectRead';
import {
  type ProjectArchive,
  getLatestProjectPhases,
  getProjectArchive,
  getProjectStatusReason,
} from './projectStatus';
import {
  ARCHIVED_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
} from './schemas';

/** The decision process a project came from. */
type ProjectProcess = {
  id: string;
  name: string;
  /** The slug of the process's decision profile. Null for a legacy process. */
  slug: string | null;
  /** False when a person runs the process. */
  isRunByOrganization: boolean;
};

/** What the caller may do on the project. For the UI only, not a gate. */
type ProjectAccess = {
  update: boolean;
  delete: boolean;
  admin: boolean;
};

/**
 * Reads a project by its profile's slug. Every caller that the procedure tier
 * admits may read it; `access` tells the UI which actions to offer.
 */
export const getProject = async ({
  slug,
  user,
}: {
  slug: string;
  user: AccessUser;
}): Promise<
  Project & {
    access: ProjectAccess;
    /** The phases the project moves through, in order. */
    phases: ProjectPhaseStatus[];
    phase: ProjectStatus;
    phaseUpdatedAt: string | null;
    previousPhase: ProjectStatus | null;
    archive: ProjectArchive | null;
    /** The first sentence of the update that set the status. Null when archived or set without an update. */
    statusReason: string | null;
    answerableStewardProfileIds: string[];
    /** The accepted stewards the caller may post an update as, in the stewards' order. */
    updateAuthorProfileIds: string[];
    process: ProjectProcess | null;
    proposals: ProjectProposal[];
  }
> => {
  const project = await getProjectRow({ db, where: { profile: { slug } } });

  if (!project) {
    throw new NotFoundError('Project', slug);
  }

  const [
    roles,
    phases,
    { phase, phaseSetAt, previousPhase },
    archive,
    statusReason,
    answerableStewardProfileIds,
    updateAuthorProfileIds,
    process,
    proposals,
  ] = await Promise.all([
    getProjectAccessRoles({ user, profileId: project.profileId }),
    getProjectPhases({ processInstanceId: project.processInstanceId }),
    getLatestProjectPhases({ profileId: project.profileId }),
    project.status.id === ARCHIVED_PROJECT_STATUS
      ? getProjectArchive({ profileId: project.profileId })
      : null,
    project.status.id === ARCHIVED_PROJECT_STATUS
      ? null
      : getProjectStatusReason({ profileId: project.profileId }),
    getAnswerableStewardProfileIds({ user, stewards: project.stewards }),
    getUpdateAuthorProfileIds({ user, profileId: project.profileId }),
    project.processInstanceId
      ? getProjectProcess({ processInstanceId: project.processInstanceId })
      : null,
    getProjectProposals({ projectId: project.id }),
  ]);

  return {
    ...project,
    phases,
    phase: resolveProjectStatus({
      phases,
      statusId: phase ?? getFirstProjectPhaseId(phases),
    }),
    phaseUpdatedAt: phaseSetAt,
    previousPhase: previousPhase
      ? resolveProjectStatus({ phases, statusId: previousPhase })
      : null,
    archive,
    statusReason,
    answerableStewardProfileIds,
    updateAuthorProfileIds: project.stewards
      .map(({ id }) => id)
      .filter((stewardProfileId) =>
        updateAuthorProfileIds.has(stewardProfileId),
      ),
    process,
    proposals,
    access: {
      update: checkPermission({ profile: permission.UPDATE }, roles),
      delete: checkPermission({ profile: permission.DELETE }, roles),
      admin: checkPermission({ profile: permission.ADMIN }, roles),
    },
  };
};

/**
 * The pending stewardships the caller may accept or decline: those of each
 * organization in which they hold the stewardship bits. In the stewards' order.
 */
const getAnswerableStewardProfileIds = async ({
  user,
  stewards,
}: {
  user: AccessUser;
  stewards: ProjectSteward[];
}): Promise<string[]> => {
  const pendingProfileIds = stewards
    .filter(({ acceptedAt }) => acceptedAt === null)
    .map(({ id }) => id);

  if (pendingProfileIds.length === 0) {
    return [];
  }

  const organizations = await db.query.organizations.findMany({
    where: { profileId: { in: pendingProfileIds } },
    columns: { id: true, profileId: true },
  });
  const answerableProfileIds = await getActingForStewardProfileIds({
    user,
    organizations,
  });

  return pendingProfileIds.filter((profileId) =>
    answerableProfileIds.has(profileId),
  );
};

const getProjectProcess = async ({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<ProjectProcess | null> => {
  const instance = await db.query.processInstances.findFirst({
    where: { id: processInstanceId },
    columns: {
      id: true,
      name: true,
      ownerProfileId: true,
      stewardProfileId: true,
    },
    with: { profile: { columns: { slug: true } } },
  });

  if (!instance) {
    return null;
  }

  const runnerOrganization = await db.query.organizations.findFirst({
    where: {
      profileId: instance.stewardProfileId ?? instance.ownerProfileId,
    },
    columns: { id: true },
  });

  return {
    id: instance.id,
    name: instance.name,
    slug: instance.profile?.slug ?? null,
    isRunByOrganization: Boolean(runnerOrganization),
  };
};
