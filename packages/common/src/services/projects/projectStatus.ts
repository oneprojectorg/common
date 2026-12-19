import {
  type AnyColumn,
  type DbClient,
  type SQL,
  db,
  and,
  desc,
  eq,
  ne,
  sql,
} from '@op/db/client';
import { type Profile, profileStatusUpdates } from '@op/db/schema';

import { CommonError } from '../../utils';
import {
  ARCHIVED_PROJECT_STATUS,
  DEFAULT_PROJECT_STATUS,
  type ProjectStatus,
  isProjectStatus,
} from './schemas';

/**
 * The project's status in SQL: the status of the latest row of
 * `profile_status_updates`, or the default when it has none.
 */
export const currentProjectStatus = (profileId: AnyColumn): SQL<string> =>
  sql<string>`coalesce((${latestStatusUpdate({ profileId, column: profileStatusUpdates.status })}), ${DEFAULT_PROJECT_STATUS})`;

/** When the project's status was set, in SQL. Null when it has no row. */
export const projectStatusUpdatedAt = (
  profileId: AnyColumn,
): SQL<string | null> =>
  sql<
    string | null
  >`(${latestStatusUpdate({ profileId, column: profileStatusUpdates.createdAt })})`;

/**
 * The project's current status, when it was set, and the status before it.
 * `currentSetAt` is null for the default status; `previous` is null when the
 * project has fewer than two rows.
 */
export const getLatestProjectStatuses = async ({
  db: client = db,
  profileId,
}: {
  db?: DbClient;
  profileId: string;
}): Promise<{
  current: ProjectStatus;
  currentSetAt: string | null;
  previous: ProjectStatus | null;
}> => {
  const [current, previous] = await client
    .select({
      status: profileStatusUpdates.status,
      createdAt: profileStatusUpdates.createdAt,
    })
    .from(profileStatusUpdates)
    .where(eq(profileStatusUpdates.profileId, profileId))
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(2);

  return {
    current: current ? toProjectStatus(current.status) : DEFAULT_PROJECT_STATUS,
    currentSetAt: current?.createdAt ?? null,
    previous: previous ? toProjectStatus(previous.status) : null,
  };
};

/**
 * The project's phase: the latest status that is not `archived`, when it was
 * set, and the phase before it. An archive hides the phase; a restore returns
 * to it.
 */
export const getLatestProjectPhases = async ({
  db: client = db,
  profileId,
}: {
  db?: DbClient;
  profileId: string;
}): Promise<{
  phase: ProjectStatus;
  phaseSetAt: string | null;
  previousPhase: ProjectStatus | null;
}> => {
  const [phase, previous] = await client
    .select({
      status: profileStatusUpdates.status,
      createdAt: profileStatusUpdates.createdAt,
    })
    .from(profileStatusUpdates)
    .where(
      and(
        eq(profileStatusUpdates.profileId, profileId),
        ne(profileStatusUpdates.status, ARCHIVED_PROJECT_STATUS),
      ),
    )
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(2);

  return {
    phase: phase ? toProjectStatus(phase.status) : DEFAULT_PROJECT_STATUS,
    phaseSetAt: phase?.createdAt ?? null,
    previousPhase: previous ? toProjectStatus(previous.status) : null,
  };
};

/** Narrows a stored status. A value outside the project statuses is a bug. */
export const toProjectStatus = (value: string): ProjectStatus => {
  if (!isProjectStatus(value)) {
    throw new CommonError(`Unknown project status: ${value}`);
  }

  return value;
};

const latestStatusUpdate = ({
  profileId,
  column,
}: {
  profileId: AnyColumn;
  column:
    | typeof profileStatusUpdates.status
    | typeof profileStatusUpdates.createdAt;
}) =>
  db
    .select({ value: column })
    .from(profileStatusUpdates)
    .where(eq(profileStatusUpdates.profileId, profileId))
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(1);

type ProjectStatusActor = {
  id: string;
  name: string;
  slug: string;
  type: Profile['type'];
};

export type ProjectArchive = {
  archivedAt: string;
  /** The profile that archived the project. Null when it was deleted. */
  archivedBy: ProjectStatusActor | null;
  /** The text of the update that gave the reason. Null when it was deleted. */
  note: string | null;
};

/**
 * The latest status row, read for an archived project: when it was archived,
 * by whom, and the reason. Null when the project is not archived.
 */
export const getProjectArchive = async ({
  profileId,
}: {
  profileId: string;
}): Promise<ProjectArchive | null> => {
  const row = await db.query.profileStatusUpdates.findFirst({
    where: { profileId },
    orderBy: { createdAt: 'desc', id: 'desc' },
    columns: { status: true, createdAt: true },
    with: {
      post: { columns: { content: true } },
      createdByProfile: {
        columns: { id: true, name: true, slug: true, type: true },
      },
    },
  });

  if (!row || row.status !== ARCHIVED_PROJECT_STATUS || !row.createdAt) {
    return null;
  }

  return {
    archivedAt: row.createdAt,
    archivedBy: row.createdByProfile,
    note: row.post?.content ?? null,
  };
};
