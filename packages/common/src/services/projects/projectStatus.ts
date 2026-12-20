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

import {
  ARCHIVED_PROJECT_STATUS,
  DEFAULT_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  PROJECT_PHASES_MAX_COUNT,
  PROJECT_PHASE_KINDS,
  type ProjectStatus,
  projectStatusSchema,
} from './schemas';
import { getFirstSentence } from './utils';

/** The reserved statuses that are not a phase. */
const NOT_PHASE_STATUSES = [ARCHIVED_PROJECT_STATUS, ON_HOLD_PROJECT_STATUS];

/**
 * The project's status in SQL, as a JSON `{ id, label, kind }`: the status of
 * the latest row of `profile_status_updates`, or the first phase of the
 * project's list when it has none. A project on hold has the status of its
 * phase. `label` and `kind` come from the process's `config.projectPhases`; a
 * default id outside that list is its own kind and has no label.
 */
export const currentProjectStatus = ({
  profileId,
  processInstanceId,
}: {
  profileId: AnyColumn;
  processInstanceId: AnyColumn;
}): SQL<unknown> =>
  sql`(
    select jsonb_build_object(
      'id', current_status.id,
      'label', phase.value ->> 'label',
      'kind', coalesce(phase.value ->> 'kind', current_status.id)
    )
    from (select ${storedProjectPhases(processInstanceId)} as phases) process_phases
    cross join lateral (
      select coalesce(
        nullif(
          (${latestStatusUpdate({ profileId, column: profileStatusUpdates.status })}),
          ${ON_HOLD_PROJECT_STATUS}
        ),
        (${latestPhaseUpdate(profileId)}),
        process_phases.phases -> 0 ->> 'id',
        ${DEFAULT_PROJECT_STATUS}
      ) as id
    ) current_status
    left join lateral (
      select value from jsonb_array_elements(process_phases.phases)
      where value ->> 'id' = current_status.id
      limit 1
    ) phase on true
  )`;

/**
 * The place of the project's status in its process's phase list, from 1, in
 * SQL. A process without its own list has the default one. Archived, and an
 * id outside the list, come after every phase.
 */
export const projectPhasePosition = ({
  profileId,
  processInstanceId,
}: {
  profileId: AnyColumn;
  processInstanceId: AnyColumn;
}): SQL<number> =>
  sql<number>`coalesce((
    select phase.position::int
    from jsonb_array_elements(
      coalesce(
        nullif(${storedProjectPhases(processInstanceId)}, '[]'::jsonb),
        ${JSON.stringify(PROJECT_PHASE_KINDS.map((id) => ({ id })))}::jsonb
      )
    ) with ordinality as phase(value, position)
    where phase.value ->> 'id' = ${currentProjectStatus({ profileId, processInstanceId })} ->> 'id'
    limit 1
  ), ${PROJECT_PHASES_MAX_COUNT + 1})`;

/** Parses the JSON that {@link currentProjectStatus} returns. */
export const parseProjectStatus = (value: unknown): ProjectStatus =>
  projectStatusSchema.parse(
    typeof value === 'string' ? JSON.parse(value) : value,
  );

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

/** When the project's status was set, in SQL. Null when it has no row. */
export const projectStatusUpdatedAt = (
  profileId: AnyColumn,
): SQL<string | null> =>
  sql<
    string | null
  >`(${latestStatusUpdate({ profileId, column: profileStatusUpdates.createdAt })})`;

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
 * The project's phase: the id of the latest status that is neither `archived`
 * nor `on_hold`, when it was set, and the phase before it. `phase` is null
 * when the project has no such row. An archive hides the phase and a hold
 * pauses it; a restore or a resume returns to it.
 */
export const getLatestProjectPhases = async ({
  db: client = db,
  profileId,
}: {
  db?: DbClient;
  profileId: string;
}): Promise<{
  phase: string | null;
  phaseSetAt: string | null;
  previousPhase: string | null;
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
        notInArray(profileStatusUpdates.status, NOT_PHASE_STATUSES),
      ),
    )
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(2);

  return {
    phase: phase?.status ?? null,
    phaseSetAt: phase?.createdAt ?? null,
    previousPhase: previous?.status ?? null,
  };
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

/** The status of the project's latest phase row, in SQL. */
const latestPhaseUpdate = (profileId: AnyColumn) =>
  db
    .select({ value: profileStatusUpdates.status })
    .from(profileStatusUpdates)
    .where(
      and(
        eq(profileStatusUpdates.profileId, profileId),
        notInArray(profileStatusUpdates.status, NOT_PHASE_STATUSES),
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
 * The first sentence of the update that set the project's latest status, or
 * the hold. Null when that status was set without an update.
 */
export const getProjectStatusReason = async ({
  profileId,
}: {
  profileId: string;
}): Promise<string | null> => {
  const row = await db.query.profileStatusUpdates.findFirst({
    where: { profileId },
    orderBy: { createdAt: 'desc', id: 'desc' },
    columns: { id: true },
    with: { post: { columns: { content: true } } },
  });

  return row?.post ? getFirstSentence(row.post.content) : null;
};
