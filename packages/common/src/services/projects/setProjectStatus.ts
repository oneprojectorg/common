import { db } from '@op/db/client';
import { profileStatusUpdates } from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { CommonError, ConflictError, ValidationError } from '../../utils';
import { getCurrentProfileId } from '../access';
import { writeOutboxEvent } from '../notifications/writeOutboxEvent';
import { lockProjectPhases } from './getProjectPhases';
import { lockProject } from './lockProject';
import {
  assertProjectAccess,
  getUpdateAuthorProfileIds,
  resolveProjectStewardAuthor,
} from './projectAuth';
import {
  getFirstProjectPhaseId,
  resolveProjectState,
  resolveProjectStatus,
} from './projectPhases';
import {
  getLatestProjectPhase,
  getLatestProjectStatuses,
} from './projectStatus';
import { writeUpdateDueAfterStatusChange } from './projectUpdateDue';
import {
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
  RESERVED_PROJECT_STATUSES,
  type RestoreProjectInput,
  type SetProjectStatusInput,
} from './schemas';
import { isProjectOwingUpdates } from './utils';

type ProjectStatusChange = {
  id: string;
  profileId: string;
  /** The phase, `dropped` or `archived`. */
  status: ProjectStatus;
  onHold: boolean;
  statusUpdatedAt: string | null;
  /** The status id of the latest row after the change: a phase id, `archived`, `on_hold` or `dropped`. */
  statusId: string;
  /** The status id of the latest row before the change. */
  previousStatusId: string;
  /** False when the project already had the status, so nothing was written. */
  isChanged: boolean;
};

/** Archiving and restoring take the bit that removing a project takes. */
const ARCHIVE_PERMISSIONS = { profile: permission.DELETE };

/**
 * Sets a project's status by adding a row to `profile_status_updates`. When
 * the project already has the status, it writes nothing. `archived`,
 * `on_hold` and `dropped` need the update that says why; an archived project
 * takes no other status until it is restored. A phase id ends a hold or a
 * drop: the current phase resumes the project, another phase moves it. A
 * dropped project cannot be put on hold.
 */
export const setProjectStatus = async ({
  user,
  projectId,
  status,
  postId,
  authorProfileId,
}: SetProjectStatusInput & { user: User }): Promise<ProjectStatusChange> => {
  const isArchive = status === ARCHIVED_PROJECT_STATUS;
  const isHold = status === ON_HOLD_PROJECT_STATUS;
  const isDrop = status === DROPPED_PROJECT_STATUS;
  const { profileId, processInstanceId } = await assertProjectAccess({
    user,
    projectId,
    permissions: isArchive
      ? ARCHIVE_PERMISSIONS
      : { profile: permission.UPDATE },
  });

  if (isArchive && !postId) {
    throw new ValidationError('An archive needs the update that says why', {
      postId: 'Required to archive a project',
    });
  }

  if (isHold && !postId) {
    throw new ValidationError('A hold needs the update that says why', {
      postId: 'Required to put a project on hold',
    });
  }

  if (isDrop && !postId) {
    throw new ValidationError('A drop needs the update that says why', {
      postId: 'Required to drop a project',
    });
  }

  if (postId && authorProfileId) {
    throw new ValidationError('The update names who made the change', {
      authorProfileId: 'Omit it when you pass the update',
    });
  }

  // A change with an update names the update's author; one without names
  // the steward organization the caller acts as, like the update would.
  const createdByProfileId = postId
    ? await assertProjectUpdatePost({ user, postId, profileId })
    : await resolveProjectStewardAuthor({
        user,
        projectProfileId: profileId,
        authorProfileId,
      });

  return recordProjectStatus({
    user,
    projectId,
    profileId,
    processInstanceId,
    postId,
    createdByProfileId,
    resolveStatus: ({ current, phases }) => {
      if (
        !isArchive &&
        !isHold &&
        !isDrop &&
        !phases.some(({ id }) => id === status)
      ) {
        throw new ValidationError(`Unknown project phase: ${status}`, {
          status: "Must be a phase of the project's list",
        });
      }

      if (current === ARCHIVED_PROJECT_STATUS && !isArchive) {
        throw new ConflictError('Restore the project to change its phase');
      }

      if (isHold && current === ON_HOLD_PROJECT_STATUS) {
        throw new ConflictError('The project is already on hold');
      }

      // An old list's dropped phase is dropped too.
      const isDropped =
        current !== ON_HOLD_PROJECT_STATUS &&
        resolveProjectStatus({ phases, statusId: current }).kind ===
          DROPPED_PROJECT_STATUS;

      if (isHold && isDropped) {
        throw new ConflictError('A dropped project cannot be put on hold');
      }

      if (isDrop && isDropped) {
        throw new ConflictError('The project is already dropped');
      }

      return status;
    },
  });
};

/**
 * Restores an archived project: adds a row with the status it had before the
 * archive, which is the row before the `archived` row. A project on hold when
 * it was archived is on hold again. A project that is not archived is left as
 * it is. The row names the steward organization the caller acts as.
 */
export const restoreProject = async ({
  user,
  projectId,
  authorProfileId,
}: RestoreProjectInput & { user: User }): Promise<ProjectStatusChange> => {
  const { profileId, processInstanceId } = await assertProjectAccess({
    user,
    projectId,
    permissions: ARCHIVE_PERMISSIONS,
  });

  return recordProjectStatus({
    user,
    projectId,
    profileId,
    processInstanceId,
    createdByProfileId: await resolveProjectStewardAuthor({
      user,
      projectProfileId: profileId,
      authorProfileId,
    }),
    resolveStatus: ({ current, previous, phaseId }) =>
      current === ARCHIVED_PROJECT_STATUS ? (previous ?? phaseId) : current,
  });
};

/**
 * The only writer of `profile_status_updates`. Under the project's lock, and a
 * share lock on its process's phase list, it reads the current status, asks
 * `resolveStatus` for the next one, and adds a row when the two differ.
 */
const recordProjectStatus = async ({
  user,
  projectId,
  profileId,
  processInstanceId,
  postId,
  createdByProfileId: requestedCreatedByProfileId,
  resolveStatus,
}: {
  user: User;
  projectId: string;
  profileId: string;
  processInstanceId: string | null;
  postId?: string;
  /** The profile the row names as the one that made the change. Omit for the caller's current profile. */
  createdByProfileId?: string;
  resolveStatus: (state: {
    /** The status id of the latest row, or the first phase when it has none. */
    current: string;
    /** The status id of the row before the latest. Null when it has none. */
    previous: string | null;
    phaseId: string;
    phases: ProjectPhaseStatus[];
  }) => string;
}): Promise<ProjectStatusChange> => {
  const createdByProfileId =
    requestedCreatedByProfileId ?? (await getCurrentProfileId(user.id));

  return db.transaction(async (tx) => {
    // Two changes at once read the current status one after the other.
    await lockProject({ tx, projectId });
    // A phase cannot be deleted while a change to it is being written.
    const phases = await lockProjectPhases({ tx, processInstanceId });

    const latest = await getLatestProjectStatuses({ db: tx, profileId });
    const phase = await getLatestProjectPhase({ db: tx, profileId });
    const current = latest.current ?? getFirstProjectPhaseId(phases);
    const phaseId = phase ?? getFirstProjectPhaseId(phases);
    const status = resolveStatus({
      current,
      previous: latest.previous,
      phaseId,
      phases,
    });

    if (current === status) {
      return {
        id: projectId,
        profileId,
        ...resolveProjectState({ phases, statusId: current, phaseId }),
        statusUpdatedAt: latest.currentSetAt,
        statusId: current,
        previousStatusId: current,
        isChanged: false,
      };
    }

    const [row] = await tx
      .insert(profileStatusUpdates)
      .values({ profileId, status, postId, createdByProfileId })
      .returning({
        id: profileStatusUpdates.id,
        createdAt: profileStatusUpdates.createdAt,
      });

    if (!row) {
      throw new CommonError('Failed to set the project status');
    }

    if (status === ARCHIVED_PROJECT_STATUS) {
      await writeOutboxEvent({
        eventName: Events.projectArchived.name,
        payload: {
          statusUpdateId: row.id,
          projectProfileId: profileId,
          actorAuthUserId: user.id,
        },
        db: tx,
      });
    }

    const isPhase = !RESERVED_PROJECT_STATUSES.includes(status);
    const state = resolveProjectState({
      phases,
      statusId: status,
      phaseId: isPhase ? status : phaseId,
    });

    await writeUpdateDueAfterStatusChange({
      tx,
      projectId,
      wasOwingUpdates: isProjectOwingUpdates(
        resolveProjectState({ phases, statusId: current, phaseId }).status.kind,
      ),
      isOwingUpdates: isProjectOwingUpdates(state.status.kind),
    });

    return {
      id: projectId,
      profileId,
      ...state,
      statusUpdatedAt: row.createdAt,
      statusId: status,
      previousStatusId: current,
      isChanged: true,
    };
  });
};

/**
 * Asserts that the post is a top-level update on the project's profile, and
 * returns its author when the caller may post as that author. The status change
 * then names the same steward organization as the update.
 */
const assertProjectUpdatePost = async ({
  user,
  postId,
  profileId,
}: {
  user: User;
  postId: string;
  profileId: string;
}): Promise<string | undefined> => {
  const [post, updateAuthorProfileIds] = await Promise.all([
    db.query.posts.findFirst({
      where: { id: postId },
      columns: { parentPostId: true, rootProfileId: true, profileId: true },
    }),
    getUpdateAuthorProfileIds({ user, profileId }),
  ]);

  if (!post || post.parentPostId !== null || post.rootProfileId !== profileId) {
    throw new ValidationError('The post is not an update on this project', {
      postId: 'Must be an update on this project',
    });
  }

  return post.profileId && updateAuthorProfileIds.has(post.profileId)
    ? post.profileId
    : undefined;
};
