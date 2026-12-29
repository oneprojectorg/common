import {
  and,
  db,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from '@op/db/client';
import {
  type Profile,
  posts,
  profileStatusUpdates,
  profiles,
} from '@op/db/schema';
import { alias, unionAll } from 'drizzle-orm/pg-core';

import { NotFoundError } from '../../utils';
import type { AccessUser } from '../access';
import { assertPostReadAccess } from '../posts/access';
import { getProjectPhases } from './getProjectPhases';
import { getFirstProjectPhaseId, resolveProjectStatus } from './projectPhases';
import {
  ARCHIVED_PROJECT_STATUS,
  type ListProjectStatusUpdatesInput,
  ON_HOLD_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
  RESERVED_PROJECT_STATUSES,
} from './schemas';

/**
 * What an update did to the hold: it put the project on hold, it resumed the
 * project in its phase, or it was posted while the project was on hold.
 */
type ProjectUpdateHold = 'put_on_hold' | 'resumed' | 'on_hold';

type ProjectUpdateStatus = {
  type: 'post';
  postId: string;
  /**
   * The status the update moved the project to. When the update changed no
   * phase, the phase the project had when it was posted.
   */
  status: ProjectStatus;
  isStatusChange: boolean;
  /** Null when the update did not touch a hold and was not posted during one. */
  hold: ProjectUpdateHold | null;
};

/** An archive whose update was deleted, or a restore, which has no update. */
type ProjectStatusEvent = {
  type: 'archived' | 'restored';
  id: string;
  createdAt: string;
  /** The profile that made the change. Null when it was deleted. */
  createdByProfile: {
    id: string;
    name: string;
    slug: string;
    type: Profile['type'];
  } | null;
};

const POST_ENTRY = 'post';
const ARCHIVED_ENTRY = 'archived';
const RESTORED_ENTRY = 'restored';

/**
 * One page of the project's timeline, newest first: the status of each update
 * in `postIds`, and the archive and restore rows with no update whose time is
 * in the page's window (`since` inclusive, `until` exclusive). The database
 * orders the two together, so each row lands in one page, in its place.
 */
export const listProjectStatusUpdates = async ({
  user,
  projectId,
  postIds,
  since,
  until,
}: ListProjectStatusUpdatesInput & { user: AccessUser }): Promise<{
  items: Array<ProjectUpdateStatus | ProjectStatusEvent>;
}> => {
  const project = await db.query.projects.findFirst({
    where: { id: projectId },
    columns: { profileId: true, processInstanceId: true },
  });

  if (!project) {
    throw new NotFoundError('Project', projectId);
  }

  const { profileId } = project;
  await assertPostReadAccess({ user, profileId });
  const phases = await getProjectPhases({
    processInstanceId: project.processInstanceId,
  });

  const updates = db
    .select({
      entryType: sql<string>`${POST_ENTRY}`.as('entry_type'),
      entryId: sql<string>`${posts.id}`.as('entry_id'),
      createdAt: sql<string>`${posts.createdAt}`.as('entry_created_at'),
      changedTo: sql<
        string | null
      >`(${latestStatus(and(eq(profileStatusUpdates.profileId, profileId), eq(profileStatusUpdates.postId, posts.id)))})`.as(
        'changed_to',
      ),
      statusWhenPosted: sql<
        string | null
      >`(${latestStatus(and(eq(profileStatusUpdates.profileId, profileId), lte(profileStatusUpdates.createdAt, posts.createdAt)))})`.as(
        'status_when_posted',
      ),
      phaseWhenPosted: sql<
        string | null
      >`(${latestStatus(and(eq(profileStatusUpdates.profileId, profileId), lte(profileStatusUpdates.createdAt, posts.createdAt), notInArray(profileStatusUpdates.status, RESERVED_PROJECT_STATUSES)))})`.as(
        'phase_when_posted',
      ),
      createdByProfileId: sql<string | null>`null::uuid`.as(
        'entry_created_by_profile_id',
      ),
    })
    .from(posts)
    .where(
      and(
        // An empty page still reads the events of its window.
        postIds.length > 0 ? inArray(posts.id, postIds) : sql`false`,
        isNull(posts.parentPostId),
        eq(posts.rootProfileId, profileId),
      ),
    );

  const statusRow = profileStatusUpdates;
  const earlierRow = alias(profileStatusUpdates, 'earlier_status_row');
  const previousStatus = db
    .select({ status: earlierRow.status })
    .from(earlierRow)
    .where(
      and(
        eq(earlierRow.profileId, statusRow.profileId),
        sql`(${earlierRow.createdAt}, ${earlierRow.id}) < (${statusRow.createdAt}, ${statusRow.id})`,
      ),
    )
    .orderBy(desc(earlierRow.createdAt), desc(earlierRow.id))
    .limit(1);

  const events = db
    .select({
      entryType:
        sql<string>`case when ${statusRow.status} = ${ARCHIVED_PROJECT_STATUS} then ${ARCHIVED_ENTRY} else ${RESTORED_ENTRY} end`.as(
          'entry_type',
        ),
      entryId: sql<string>`${statusRow.id}`.as('entry_id'),
      createdAt: sql<string>`${statusRow.createdAt}`.as('entry_created_at'),
      changedTo: sql<string | null>`null::text`.as('changed_to'),
      statusWhenPosted: sql<string | null>`null::text`.as('status_when_posted'),
      phaseWhenPosted: sql<string | null>`null::text`.as('phase_when_posted'),
      createdByProfileId: sql<
        string | null
      >`${statusRow.createdByProfileId}`.as('entry_created_by_profile_id'),
    })
    .from(statusRow)
    .where(
      and(
        eq(statusRow.profileId, profileId),
        isNull(statusRow.postId),
        or(
          eq(statusRow.status, ARCHIVED_PROJECT_STATUS),
          sql`(${previousStatus}) = ${ARCHIVED_PROJECT_STATUS}`,
        ),
        since ? gte(statusRow.createdAt, since) : undefined,
        until ? lt(statusRow.createdAt, until) : undefined,
      ),
    );

  const entries = unionAll(updates, events).as('timeline_entries');

  // db.select: the page is read from a union of posts and status rows.
  const rows = await db
    .select({
      entryType: entries.entryType,
      entryId: entries.entryId,
      createdAt: sql<string>`${entries.createdAt}::text`,
      changedTo: entries.changedTo,
      statusWhenPosted: entries.statusWhenPosted,
      phaseWhenPosted: entries.phaseWhenPosted,
      createdByProfileId: profiles.id,
      createdByName: profiles.name,
      createdBySlug: profiles.slug,
      createdByType: profiles.type,
    })
    .from(entries)
    .leftJoin(profiles, eq(profiles.id, entries.createdByProfileId))
    .orderBy(desc(entries.createdAt), desc(entries.entryId));

  return { items: rows.map((row) => toTimelineItem({ row, phases })) };
};

const toTimelineItem = ({
  row,
  phases,
}: {
  phases: ProjectPhaseStatus[];
  row: {
    entryType: string;
    entryId: string;
    createdAt: string;
    changedTo: string | null;
    statusWhenPosted: string | null;
    phaseWhenPosted: string | null;
    createdByProfileId: string | null;
    createdByName: string | null;
    createdBySlug: string | null;
    createdByType: Profile['type'] | null;
  };
}): ProjectUpdateStatus | ProjectStatusEvent => {
  if (row.entryType === ARCHIVED_ENTRY || row.entryType === RESTORED_ENTRY) {
    return {
      type: row.entryType,
      id: row.entryId,
      createdAt: row.createdAt,
      createdByProfile:
        row.createdByProfileId &&
        row.createdByName !== null &&
        row.createdBySlug !== null &&
        row.createdByType !== null
          ? {
              id: row.createdByProfileId,
              name: row.createdByName,
              slug: row.createdBySlug,
              type: row.createdByType,
            }
          : null,
    };
  }

  return {
    type: POST_ENTRY,
    postId: row.entryId,
    ...resolveUpdateStatus({ phases, ...row }),
  };
};

/**
 * The status and hold of an update. The client posts the update before it
 * sets the status, so the row an update made is later than the update, and
 * the latest row at the update's time is the one before it.
 */
const resolveUpdateStatus = ({
  phases,
  changedTo,
  statusWhenPosted,
  phaseWhenPosted,
}: {
  phases: ProjectPhaseStatus[];
  changedTo: string | null;
  statusWhenPosted: string | null;
  phaseWhenPosted: string | null;
}): Omit<ProjectUpdateStatus, 'type' | 'postId'> => {
  const phaseId = phaseWhenPosted ?? getFirstProjectPhaseId(phases);
  const wasOnHold = statusWhenPosted === ON_HOLD_PROJECT_STATUS;

  if (changedTo === ON_HOLD_PROJECT_STATUS) {
    return {
      status: resolveProjectStatus({ phases, statusId: phaseId }),
      isStatusChange: true,
      hold: 'put_on_hold',
    };
  }

  if (changedTo !== null) {
    return {
      status: resolveProjectStatus({ phases, statusId: changedTo }),
      isStatusChange: true,
      hold: wasOnHold && changedTo === phaseId ? 'resumed' : null,
    };
  }

  return {
    status: resolveProjectStatus({
      phases,
      statusId: wasOnHold ? phaseId : (statusWhenPosted ?? phaseId),
    }),
    isStatusChange: false,
    hold: wasOnHold ? 'on_hold' : null,
  };
};

const latestStatus = (condition: ReturnType<typeof and>) =>
  db
    .select({ status: profileStatusUpdates.status })
    .from(profileStatusUpdates)
    .where(condition)
    .orderBy(
      desc(profileStatusUpdates.createdAt),
      desc(profileStatusUpdates.id),
    )
    .limit(1);
