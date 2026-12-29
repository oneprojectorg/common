import {
  type AnyColumn,
  type DbClient,
  type SQL,
  db,
  and,
  desc,
  eq,
  notInArray,
  sql,
} from '@op/db/client';
import {
  type Profile,
  processInstances,
  profileStatusUpdates,
} from '@op/db/schema';

import { DEFAULT_PROJECT_PHASES } from './projectPhases';
import {
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASES_MIN_COUNT,
  PROJECT_PHASE_COLORS,
  PROJECT_PHASE_KINDS,
  type ProjectPhaseKind,
  type ProjectStatus,
  RESERVED_PROJECT_STATUSES,
  projectStatusSchema,
} from './schemas';
import { resolveProjectStatusHistory } from './utils';

/** The statuses that are their own kind when the phase list leaves them out. */
const OWN_KIND_STATUSES: string[] = [
  ...PROJECT_PHASE_KINDS,
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
];

/**
 * The project's status in SQL, as a JSON `{ id, label, kind, color }`: the
 * status of the latest row of `profile_status_updates`, or the first phase of
 * the project's list when it has none. A project on hold has the status of
 * its phase. `label` and `color` come from the process's phase list, and the
 * kind of a phase from its place in it. `dropped`, `archived` and a default id
 * outside the list are their own kind and have no label; any other id outside
 * the list is a dropped phase of an old list, so it is `dropped`.
 */
export const currentProjectStatus = ({
  profileId,
  processInstanceId,
}: {
  profileId: AnyColumn;
  processInstanceId: AnyColumn;
}): SQL<unknown> =>
  sql`(${projectStatusWithPosition({ profileId, processInstanceId })} - 'position')`;

/**
 * {@link currentProjectStatus} with the place of its phase in the list, from
 * 1, as `position`. `position` is null for a status outside the list.
 */
const projectStatusWithPosition = ({
  profileId,
  processInstanceId,
}: {
  profileId: AnyColumn;
  processInstanceId: AnyColumn;
}): SQL =>
  sql`(
    select jsonb_build_object(
      'id', resolved_status.id,
      'position', phase.position,
      'label', phase.value ->> 'label',
      'kind', case
        when phase.position is null then resolved_status.id
        when phase.position = 1 then ${'not_started' satisfies ProjectPhaseKind}::text
        when phase.position = jsonb_array_length(process_phases.phases) then ${'complete' satisfies ProjectPhaseKind}::text
        else ${'in_progress' satisfies ProjectPhaseKind}::text
      end,
      'color', case
        when phase.value ->> 'color' in (${sql.join(
          PROJECT_PHASE_COLORS.map((color) => sql`${color}::text`),
          sql`, `,
        )}) then phase.value ->> 'color'
      end
    )
    from (select ${projectPhaseList(processInstanceId)} as phases) process_phases
    cross join lateral (
      select coalesce(
        nullif(
          (${latestStatusUpdate({ profileId, column: profileStatusUpdates.status })}),
          ${ON_HOLD_PROJECT_STATUS}
        ),
        (${latestPhaseUpdate(profileId)}),
        process_phases.phases -> 0 ->> 'id'
      ) as id
    ) current_status
    left join lateral (
      select listed.value, listed.position
      from jsonb_array_elements(process_phases.phases) with ordinality as listed(value, position)
      where listed.value ->> 'id' = current_status.id
      limit 1
    ) phase on true
    cross join lateral (
      select case
        when phase.position is not null
          or current_status.id in (${sql.join(
            OWN_KIND_STATUSES.map((status) => sql`${status}::text`),
            sql`, `,
          )})
          then current_status.id
        else ${DROPPED_PROJECT_STATUS}::text
      end as id
    ) resolved_status
  )`;

/**
 * The place of the project's status in its process's phase list, from 1, in
 * SQL. A process without its own list has the default one. A dropped project,
 * and an id outside the list, come after every phase, and an archived project
 * after those.
 */
export const projectPhasePosition = ({
  profileId,
  processInstanceId,
}: {
  profileId: AnyColumn;
  processInstanceId: AnyColumn;
}): SQL<number> =>
  sql<number>`(
    select coalesce(
      (current_status.value ->> 'position')::int,
      case
        when current_status.value ->> 'id' = ${ARCHIVED_PROJECT_STATUS}::text then ${PROJECT_PHASES_MAX_COUNT + 2}::int
        else ${PROJECT_PHASES_MAX_COUNT + 1}::int
      end
    )
    from (
      select ${projectStatusWithPosition({ profileId, processInstanceId })} as value
    ) current_status
  )`;

/** Parses the JSON that {@link currentProjectStatus} returns. */
export const parseProjectStatus = (value: unknown): ProjectStatus =>
  projectStatusSchema.parse(
    typeof value === 'string' ? JSON.parse(value) : value,
  );

/**
 * The phases of the project's process in SQL, as `parseStoredProjectPhases`
 * reads them: the stored list without the dropped phases of an old list, or
 * the default list when the process stores fewer than two other phases.
 */
const projectPhaseList = (processInstanceId: AnyColumn): SQL =>
  sql`(
    select case
      when jsonb_array_length(kept.phases) >= ${PROJECT_PHASES_MIN_COUNT}::int then kept.phases
      else ${JSON.stringify(DEFAULT_PROJECT_PHASES)}::jsonb
    end
    from (
      select coalesce(jsonb_agg(stored.value order by stored.position), '[]'::jsonb) as phases
      from jsonb_array_elements(${storedProjectPhases(processInstanceId)}) with ordinality as stored(value, position)
      where coalesce(stored.value ->> 'kind', '') <> ${DROPPED_PROJECT_STATUS}::text
        and stored.value ->> 'id' not in (${sql.join(
          RESERVED_PROJECT_STATUSES.map((status) => sql`${status}::text`),
          sql`, `,
        )})
    ) kept
  )`;

/** The process's stored phase list in SQL, or an empty array. */
const storedProjectPhases = (processInstanceId: AnyColumn): SQL =>
  sql`coalesce((
    select ${processInstances.instanceData} #> '{config,projectPhases}'
    from ${processInstances}
    where ${processInstances.id} = ${processInstanceId}
      and jsonb_typeof(${processInstances.instanceData} #> '{config,projectPhases}') = 'array'
  ), '[]'::jsonb)`;

/** Whether the project's latest row is `on_hold`, in SQL. */
export const projectIsOnHold = (profileId: AnyColumn): SQL<boolean> =>
  sql<boolean>`coalesce((${latestStatusUpdate({ profileId, column: profileStatusUpdates.status })}) = ${ON_HOLD_PROJECT_STATUS}, false)`;

/**
 * When the project's status was set, in SQL. Null when it has no row. A
 * restored archive and its restore are left out, as in
 * `resolveProjectStatusHistory`, so a restore keeps the date of the status.
 */
export const projectStatusUpdatedAt = (
  profileId: AnyColumn,
): SQL<string | null> =>
  sql<string | null>`(
    select status_row.created_at
    from (
      select
        ${profileStatusUpdates.id} as id,
        ${profileStatusUpdates.status} as status,
        ${profileStatusUpdates.postId} as post_id,
        ${profileStatusUpdates.createdAt} as created_at,
        lag(${profileStatusUpdates.status}) over status_order as previous_status,
        lead(${profileStatusUpdates.id}) over status_order as next_id
      from ${profileStatusUpdates}
      where ${profileStatusUpdates.profileId} = ${profileId}
      window status_order as (order by ${profileStatusUpdates.createdAt}, ${profileStatusUpdates.id})
    ) status_row
    where not (status_row.status = ${ARCHIVED_PROJECT_STATUS} and status_row.next_id is not null)
      and not (status_row.previous_status = ${ARCHIVED_PROJECT_STATUS} and status_row.post_id is null)
    order by status_row.created_at desc, status_row.id desc
    limit 1
  )`;

/**
 * The status id of the project's latest row, when it was set, and the status
 * id before it. `current` is null when the project has no row; `previous` is
 * null when it has fewer than two.
 */
export const getLatestProjectStatuses = async ({
  db: client = db,
  profileId,
}: {
  db?: DbClient;
  profileId: string;
}): Promise<{
  current: string | null;
  currentSetAt: string | null;
  previous: string | null;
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
    current: current?.status ?? null,
    currentSetAt: current?.createdAt ?? null,
    previous: previous?.status ?? null,
  };
};

/**
 * The project's phase: the id of the latest status that is not reserved
 * (`archived`, `on_hold`, `dropped`). Null when the project has no such row.
 * An archive hides the phase, a hold pauses it and a drop stops it; a
 * restore, a resume or a move returns to it.
 */
export const getLatestProjectPhase = async ({
  db: client = db,
  profileId,
}: {
  db?: DbClient;
  profileId: string;
}): Promise<string | null> => {
  const [phase] = await client
    .select({ status: profileStatusUpdates.status })
    .from(profileStatusUpdates)
    .where(
      and(
        eq(profileStatusUpdates.profileId, profileId),
        notInArray(profileStatusUpdates.status, RESERVED_PROJECT_STATUSES),
      ),
    )
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(1);

  return phase?.status ?? null;
};

const latestStatusUpdate = ({
  profileId,
  column,
}: {
  profileId: AnyColumn;
  column: typeof profileStatusUpdates.status;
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

/** The status of the project's latest phase row, in SQL. */
const latestPhaseUpdate = (profileId: AnyColumn) =>
  db
    .select({ value: profileStatusUpdates.status })
    .from(profileStatusUpdates)
    .where(
      and(
        eq(profileStatusUpdates.profileId, profileId),
        notInArray(profileStatusUpdates.status, RESERVED_PROJECT_STATUSES),
      ),
    )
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

/**
 * The project's phase, the date it reached each phase, and the reason of its
 * status, read from all its status rows. See `resolveProjectStatusHistory`.
 */
export const getProjectStatusHistory = async ({
  profileId,
}: {
  profileId: string;
}): Promise<ReturnType<typeof resolveProjectStatusHistory>> => {
  const rows = await db.query.profileStatusUpdates.findMany({
    where: { profileId, createdAt: { isNotNull: true } },
    orderBy: { createdAt: 'asc', id: 'asc' },
    columns: { status: true, createdAt: true, postId: true },
    with: { post: { columns: { content: true } } },
  });

  return resolveProjectStatusHistory(
    rows.flatMap(({ status, createdAt, postId, post }) =>
      createdAt
        ? [{ status, createdAt, postId, postContent: post?.content ?? null }]
        : [],
    ),
  );
};
