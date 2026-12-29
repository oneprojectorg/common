import { and, asc, count, db, eq, isNull, notExists } from '@op/db/client';
import {
  type Profile,
  posts,
  postsToProfiles,
  profileStatusUpdates,
  profileStewards,
  profiles,
  projects,
} from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';

import type { MoneyAmount } from '../../money';
import { NotFoundError } from '../../utils';
import { type AccessUser, getCurrentProfileId } from '../access';
import { postModerationFilter } from '../posts/listPosts';
import { getProjectPhases } from './getProjectPhases';
import { projectLastUpdatedAt } from './listProjects';
import {
  canSetProjectUpdateCadence,
  getActingForStewardProfileIds,
  getProjectAccessRoles,
  getUpdateAuthorProfileIds,
} from './projectAuth';
import { getFirstProjectPhaseId, resolveProjectStatus } from './projectPhases';
import { getProjectProposalReadContext } from './projectProposalAccess';
import {
  type ProjectProposal,
  getProjectProposals,
} from './projectProposalLinks';
import {
  type ProjectProposalSummary,
  getProjectProposalSummaries,
} from './projectProposalSummaries';
import {
  type Project,
  type ProjectSteward,
  getProjectRow,
} from './projectRead';
import {
  type ProjectArchive,
  getProjectArchive,
  getProjectStatusHistory,
} from './projectStatus';
import {
  ARCHIVED_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
} from './schemas';
import { isCreationStewardLink } from './stewardLinks';

/** An organization or person named as the creator of a project. */
type ProjectCreator = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
};

/** The decision process a project came from. */
type ProjectProcess = {
  id: string;
  name: string;
  /** The slug of the process's decision profile. Null for a legacy process. */
  slug: string | null;
  /** False when a person runs the process. */
  isRunByOrganization: boolean;
  /** The name of the organization that runs the process. Null when a person runs it. */
  organizationName: string | null;
};

/** What the caller may do on the project. For the UI only, not a gate. */
type ProjectAccess = {
  update: boolean;
  delete: boolean;
  admin: boolean;
  setUpdateCadence: boolean;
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
    /** When the project last reached each phase, by phase id. A restore reaches none. */
    phaseReachedDates: Record<string, string>;
    previousPhase: ProjectStatus | null;
    archive: ProjectArchive | null;
    /** The first sentence of the update that set the status. Null when archived or set without an update. */
    statusReason: string | null;
    answerableStewardProfileIds: string[];
    /** The accepted stewards the caller may post an update as, in the stewards' order. */
    updateAuthorProfileIds: string[];
    process: ProjectProcess | null;
    proposals: ProjectProposal[];
    /** The amount of a project made from one proposal. Null for none, or from scratch. */
    amount: MoneyAmount | null;
    /** The categories every proposal of the project has. Empty from scratch. */
    categories: string[];
    /** The top-level updates the caller can see in the project's timeline. */
    updateCount: number;
    /** When the newest update was posted. Null when the project has none. */
    lastUpdatedAt: string | null;
    /** The stewards linked when the project was created, else the profile that created it. Empty when neither is known. */
    creators: ProjectCreator[];
  }
> => {
  const project = await getProjectRow({ db, where: { profile: { slug } } });

  if (!project) {
    throw new NotFoundError('Project', slug);
  }

  const rolesPromise = getProjectAccessRoles({
    user,
    profileId: project.profileId,
  });

  const [
    roles,
    updateCount,
    creators,
    phases,
    { phase, phaseSetAt, previousPhase, phaseReachedDates, statusReason },
    archive,
    answerableStewardProfileIds,
    updateAuthorProfileIds,
    process,
    proposalsOfCaller,
    canSetUpdateCadence,
    lastUpdatedAt,
  ] = await Promise.all([
    rolesPromise,
    rolesPromise.then((projectRoles) =>
      getProjectUpdateCount({
        user,
        profileId: project.profileId,
        isProjectAdmin: checkPermission(
          { profile: permission.ADMIN },
          projectRoles,
        ),
      }),
    ),
    getProjectCreators({ projectId: project.id }),
    getProjectPhases({ processInstanceId: project.processInstanceId }),
    getProjectStatusHistory({ profileId: project.profileId }),
    project.status.id === ARCHIVED_PROJECT_STATUS
      ? getProjectArchive({ profileId: project.profileId })
      : null,
    getAnswerableStewardProfileIds({ user, stewards: project.stewards }),
    getUpdateAuthorProfileIds({ user, profileId: project.profileId }),
    project.processInstanceId
      ? getProjectProcess({ processInstanceId: project.processInstanceId })
      : null,
    getProjectProposalsOfCaller({ user, project }),
    rolesPromise.then((projectRoles) =>
      canSetProjectUpdateCadence({ user, project, roles: projectRoles }),
    ),
    getProjectLastUpdatedAt({ projectId: project.id }),
  ]);

  return {
    ...project,
    phases,
    phase: resolveProjectStatus({
      phases,
      statusId: phase ?? getFirstProjectPhaseId(phases),
    }),
    phaseUpdatedAt: phaseSetAt,
    phaseReachedDates,
    previousPhase: previousPhase
      ? resolveProjectStatus({ phases, statusId: previousPhase })
      : null,
    archive,
    statusReason:
      project.status.id === ARCHIVED_PROJECT_STATUS ? null : statusReason,
    answerableStewardProfileIds,
    updateAuthorProfileIds: project.stewards
      .map(({ id }) => id)
      .filter((stewardProfileId) =>
        updateAuthorProfileIds.has(stewardProfileId),
      ),
    process,
    proposals: proposalsOfCaller.list,
    amount: proposalsOfCaller.summary?.amount ?? null,
    categories: proposalsOfCaller.summary?.categories ?? [],
    updateCount,
    lastUpdatedAt,
    creators,
    access: {
      update: checkPermission({ profile: permission.UPDATE }, roles),
      delete: checkPermission({ profile: permission.DELETE }, roles),
      admin: checkPermission({ profile: permission.ADMIN }, roles),
      setUpdateCadence: canSetUpdateCadence,
    },
  };
};

/**
 * The top-level posts on the project's profile that its timeline lists as
 * updates: the reason of an archive shows as the archive line, so it does not
 * count. As in the timeline, a flagged update counts only for its author and
 * for the project's admins.
 */
const getProjectUpdateCount = async ({
  user,
  profileId,
  isProjectAdmin,
}: {
  user: AccessUser;
  profileId: string;
  isProjectAdmin: boolean;
}): Promise<number> => {
  const actorProfileId = isProjectAdmin
    ? undefined
    : await getCurrentProfileId(user.id);

  const [row] = await db
    .select({ total: count() })
    .from(postsToProfiles)
    .innerJoin(
      posts,
      and(
        eq(posts.id, postsToProfiles.postId),
        isNull(posts.parentPostId),
        isProjectAdmin
          ? undefined
          : postModerationFilter(posts, actorProfileId),
      ),
    )
    .where(
      and(
        eq(postsToProfiles.profileId, profileId),
        notExists(
          db
            .select({ id: profileStatusUpdates.id })
            .from(profileStatusUpdates)
            .where(
              and(
                eq(profileStatusUpdates.postId, posts.id),
                eq(profileStatusUpdates.status, ARCHIVED_PROJECT_STATUS),
              ),
            ),
        ),
      ),
    );

  return row?.total ?? 0;
};

/**
 * The names on the project's created row, by the History's rule: the stewards
 * linked in the project's creation, else the profile that created it.
 */
const getProjectCreators = async ({
  projectId,
}: {
  projectId: string;
}): Promise<ProjectCreator[]> => {
  const creatorColumns = {
    id: profiles.id,
    name: profiles.name,
    slug: profiles.slug,
    type: profiles.type,
  };

  const creationStewards = await db
    .select(creatorColumns)
    .from(profileStewards)
    .innerJoin(projects, eq(projects.profileId, profileStewards.profileId))
    .innerJoin(profiles, eq(profiles.id, profileStewards.stewardProfileId))
    .where(and(eq(projects.id, projectId), isCreationStewardLink()))
    .orderBy(asc(profileStewards.id));

  if (creationStewards.length > 0) {
    return creationStewards;
  }

  return db
    .select(creatorColumns)
    .from(projects)
    .innerJoin(profiles, eq(profiles.id, projects.createdByProfileId))
    .where(eq(projects.id, projectId));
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

/** The proposals of the project as the caller may read them, and what the project shows of them. */
const getProjectProposalsOfCaller = async ({
  user,
  project,
}: {
  user: AccessUser;
  project: Project;
}): Promise<{
  list: ProjectProposal[];
  summary: ProjectProposalSummary | undefined;
}> => {
  const readContext = project.processInstanceId
    ? await getProjectProposalReadContext({
        user,
        processInstanceId: project.processInstanceId,
      })
    : null;
  const [list, summaries] = await Promise.all([
    getProjectProposals({ projectId: project.id, readContext }),
    getProjectProposalSummaries({ projectIds: [project.id] }),
  ]);

  return { list, summary: summaries.get(project.id) };
};

const getProjectLastUpdatedAt = async ({
  projectId,
}: {
  projectId: string;
}): Promise<string | null> => {
  const row = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: {},
    extras: {
      lastUpdatedAt: (table) =>
        projectLastUpdatedAt(table.profileId).as('last_updated_at'),
    },
  });

  return row?.lastUpdatedAt ?? null;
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
    with: { profile: { columns: { name: true } } },
  });

  return {
    id: instance.id,
    name: instance.name,
    slug: instance.profile?.slug ?? null,
    isRunByOrganization: Boolean(runnerOrganization),
    organizationName: runnerOrganization?.profile.name ?? null,
  };
};
