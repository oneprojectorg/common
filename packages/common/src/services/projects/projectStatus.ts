import {
  type AnyColumn,
  type DbClient,
  type SQL,
  db,
  desc,
  eq,
  sql,
} from '@op/db/client';
import { profileStatusUpdates } from '@op/db/schema';

import { CommonError } from '../../utils';
import {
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
