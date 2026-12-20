import {
  type SQL,
  and,
  db,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  not,
  notInArray,
  or,
  sql,
} from '@op/db/client';
import {
  posts,
  profileStatusUpdates,
  profileStewards,
  projects,
} from '@op/db/schema';
import { checkPermission, permission } from 'access-zones';
import { alias, unionAll } from 'drizzle-orm/pg-core';

import { type Paginated, decodeCursor, encodeCursor } from '../../utils';
import { type AccessUser, getCurrentProfileId } from '../access';
import { isAnonymousAuthor } from '../decision/proposalAuthor';
import { type ProposalReadContext } from '../decision/proposalVisibility';
import { postModerationFilter } from '../posts/listPosts';
import { getProjectPhases } from './getProjectPhases';
import { getProjectAccess } from './projectAuth';
import { getFirstProjectPhaseId, resolveProjectStatus } from './projectPhases';
import { getProjectProposalReadContext } from './projectProposalAccess';
import { getProjectProposalOriginsQuery } from './projectProposalLinks';
import { type ProjectSteward } from './projectRead';
import {
  ARCHIVED_PROJECT_STATUS,
  type ListProjectHistoryInput,
  ON_HOLD_PROJECT_STATUS,
  type ProjectHistoryEventType,
  type ProjectStatus,
} from './schemas';

type ProjectHistoryProfile = Pick<
  ProjectSteward,
  'id' | 'name' | 'slug' | 'type' | 'avatarImage'
> & {
  /** An anonymous account is shown by name, with no link to its profile. */
  isAnonymous: boolean;
};

type ProjectHistoryEvent = {
  id: string;
  type: ProjectHistoryEventType;
  occurredAt: string;
  /**
   * The profile that created the project or set a status, the steward
   * organization of a steward event, or the submitter of a proposal. Null
   * when it is not known, is gone, or the caller cannot read the proposal.
   */
  profile: ProjectHistoryProfile | null;
  /**
   * The steward organizations linked and accepted when the project was
   * created, on a `created` event. Empty for other events.
   */
  stewards: ProjectHistoryProfile[];
  /** The phase a `status_changed` or `resumed` event moved the project to. */
  status: ProjectStatus | null;
  /** The reason of an `archived` event. Null when its update is gone or hidden. */
  note: string | null;
  /** The proposal of a `proposal_submitted` or `proposal_selected` event. */
  proposalId: string | null;
  /**
   * The votes of a `proposal_selected` event, and of a `proposal_submitted`
   * event of a selected proposal in a project made from several proposals.
   */
  voteCount: number | null;
};

type ProjectHistoryCursor = { value: string; id: string };

/**
 * What happened to the project, newest first: for a project made from
 * proposals, when each one was submitted and selected (one row for each
 * proposal of a combined project); its creation, each steward ask
 * and acceptance after it, each removal of an accepted steward, and each
 * status change. Every caller that the procedure tier admits may read it, as
 * `getProject`; an ask that is not accepted shows only to project Admins, who
 * are the ones that see pending stewards. A removed link keeps its rows.
 */
export const listProjectHistory = async ({
  user,
  projectId,
  cursor,
  limit,
}: ListProjectHistoryInput & { user: AccessUser }): Promise<
  Paginated<ProjectHistoryEvent>
> => {
  const [{ project, roles }, actorProfileId] = await Promise.all([
    getProjectAccess({ user, projectId }),
    getCurrentProfileId(user.id),
  ]);
  const [phases, proposalReadContext] = await Promise.all([
    getProjectPhases({ processInstanceId: project.processInstanceId }),
    project.processInstanceId
      ? getProjectProposalReadContext({
          user,
          processInstanceId: project.processInstanceId,
        })
      : null,
  ]);
  const isProjectAdmin = checkPermission({ profile: permission.ADMIN }, roles);

  const events = getProjectHistoryEvents({
    projectId,
    profileId: project.profileId,
    isProjectAdmin,
    actorProfileId,
    firstPhaseId: getFirstProjectPhaseId(phases),
    proposalReadContext,
  });
  const decodedCursor = cursor
    ? decodeCursor<ProjectHistoryCursor>(cursor)
    : null;

  const rows = await db
    .select()
    .from(events)
    .where(
      decodedCursor
        ? sql`(${events.occurredAt}, ${events.eventKey}) < (${decodedCursor.value}::timestamptz, ${decodedCursor.id}::text)`
        : undefined,
    )
    .orderBy(desc(events.occurredAt), desc(events.eventKey))
    .limit(limit + 1);

  const page = rows.slice(0, limit);
  const profileIds = [
    ...new Set(
      page.flatMap(({ profileId, stewardProfileIds }) => [
        ...(profileId ? [profileId] : []),
        ...(stewardProfileIds ?? []),
      ]),
    ),
  ];
  const profiles =
    profileIds.length > 0
      ? await db.query.profiles.findMany({
          where: { id: { in: profileIds } },
          columns: { id: true, name: true, slug: true, type: true },
          with: {
            avatarImage: { columns: { id: true, name: true, metadata: true } },
            profileUsers: {
              columns: {},
              with: { authUser: { columns: { isAnonymous: true } } },
            },
          },
        })
      : [];
  const profilesById = new Map(
    profiles.map(({ profileUsers, ...profile }) => [
      profile.id,
      { ...profile, isAnonymous: isAnonymousAuthor(profileUsers) },
    ]),
  );

  const lastRow = page.at(-1);
  const next =
    rows.length > limit && lastRow
      ? encodeCursor<ProjectHistoryCursor>({
          value: lastRow.occurredAt,
          id: lastRow.eventKey,
        })
      : null;

  return {
    items: page.map((row) => ({
      id: row.eventKey,
      type: row.type,
      occurredAt: row.occurredAt,
      profile: (row.profileId && profilesById.get(row.profileId)) || null,
      stewards: (row.stewardProfileIds ?? []).flatMap(
        (stewardProfileId) => profilesById.get(stewardProfileId) ?? [],
      ),
      status:
        (row.type === 'status_changed' || row.type === 'resumed') &&
        row.status !== null
          ? resolveProjectStatus({ phases, statusId: row.status })
          : null,
      note: row.type === 'archived' ? row.note : null,
      proposalId: row.proposalId,
      voteCount: row.voteCount,
    })),
    next,
  };
};

/**
 * The events of one project from all their sources, as one subquery. Each
 * `event_key` is unique, so it orders events that share a time. A project
 * Admin sees pending asks and flagged archive reasons, as in the feed.
 */
const getProjectHistoryEvents = ({
  projectId,
  profileId,
  isProjectAdmin,
  actorProfileId,
  firstPhaseId,
  proposalReadContext,
}: {
  projectId: string;
  profileId: string;
  isProjectAdmin: boolean;
  actorProfileId: string;
  /** The phase of a project with no phase row. */
  firstPhaseId: string;
  /** Null when the caller cannot read the process, or there is none. */
  proposalReadContext: ProposalReadContext | null;
}) => {
  const origins = getProjectProposalOriginsQuery({
    projectId,
    readContext: proposalReadContext,
  });

  // A project made from several proposals tells of each selection on the
  // proposal's submitted row.
  const proposalSubmitted = db
    .select(
      eventColumns({
        key: sql`'proposal_submitted:' || ${origins.linkId}`,
        type: sql`'proposal_submitted'::text`,
        occurredAt: sql`${origins.submittedAt}`,
        profileId: sql`${origins.submitterProfileId}`,
        proposalId: sql`${origins.proposalId}`,
        voteCount: sql`case when ${origins.linkCount} > 1 and ${origins.selectedAt} is not null then ${origins.voteCount} end`,
      }),
    )
    .from(origins);

  const proposalSelected = db
    .select(
      eventColumns({
        key: sql`'proposal_selected:' || ${origins.linkId}`,
        type: sql`'proposal_selected'::text`,
        occurredAt: sql`${origins.selectedAt}`,
        profileId: sql`null`,
        proposalId: sql`${origins.proposalId}`,
        voteCount: sql`${origins.voteCount}`,
      }),
    )
    .from(origins)
    .where(and(isNotNull(origins.selectedAt), eq(origins.linkCount, 1)));

  // A steward link made and accepted in the project's own creation
  // transaction, where now() is one time.
  const isCreationStewardLink = sql`(${profileStewards.createdAt}, ${profileStewards.acceptedAt}) is not distinct from (${projects.createdAt}, ${projects.createdAt})`;

  const created = db
    .select(
      eventColumns({
        key: sql`'created:' || ${projects.id}`,
        type: sql`'created'::text`,
        occurredAt: sql`${projects.createdAt}`,
        profileId: sql`${projects.createdByProfileId}`,
        stewardProfileIds: sql`array(
          select ${profileStewards.stewardProfileId}
          from ${profileStewards}
          where ${profileStewards.profileId} = ${projects.profileId}
            and ${isCreationStewardLink}
          order by ${profileStewards.id}
        )`,
        status: sql`null::text`,
        note: sql`null::text`,
      }),
    )
    .from(projects)
    .where(and(eq(projects.id, projectId), isNotNull(projects.createdAt)));

  // A link accepted when it was made (by its own organization) had no ask.
  const stewardAsked = db
    .select(
      eventColumns({
        key: sql`'steward_added:' || ${profileStewards.id}`,
        type: sql`'steward_added'::text`,
        occurredAt: sql`${profileStewards.createdAt}`,
        profileId: sql`${profileStewards.stewardProfileId}`,
        stewardProfileIds: sql`null`,
        status: sql`null::text`,
        note: sql`null::text`,
      }),
    )
    .from(profileStewards)
    .where(
      and(
        eq(profileStewards.profileId, profileId),
        isNotNull(profileStewards.createdAt),
        or(
          isNull(profileStewards.acceptedAt),
          gt(profileStewards.acceptedAt, profileStewards.createdAt),
        ),
        isProjectAdmin ? undefined : isNotNull(profileStewards.acceptedAt),
      ),
    );

  // The created event tells of the links made with the project.
  const stewardJoined = db
    .select(
      eventColumns({
        key: sql`'steward_joined:' || ${profileStewards.id}`,
        type: sql`'steward_joined'::text`,
        occurredAt: sql`${profileStewards.acceptedAt}`,
        profileId: sql`${profileStewards.stewardProfileId}`,
        stewardProfileIds: sql`null`,
        status: sql`null::text`,
        note: sql`null::text`,
      }),
    )
    .from(profileStewards)
    .innerJoin(projects, eq(projects.id, projectId))
    .where(
      and(
        eq(profileStewards.profileId, profileId),
        isNotNull(profileStewards.acceptedAt),
        not(isCreationStewardLink),
      ),
    );

  // A declined or withdrawn ask was never a steward, so it has no row.
  const stewardRemoved = db
    .select(
      eventColumns({
        key: sql`'steward_removed:' || ${profileStewards.id}`,
        type: sql`'steward_removed'::text`,
        occurredAt: sql`${profileStewards.deletedAt}`,
        profileId: sql`${profileStewards.stewardProfileId}`,
        stewardProfileIds: sql`null`,
        status: sql`null::text`,
        note: sql`null::text`,
      }),
    )
    .from(profileStewards)
    .where(
      and(
        eq(profileStewards.profileId, profileId),
        isNotNull(profileStewards.acceptedAt),
        isNotNull(profileStewards.deletedAt),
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

  const earlierPhaseRow = alias(profileStatusUpdates, 'earlier_phase_row');
  const previousPhase = db
    .select({ status: earlierPhaseRow.status })
    .from(earlierPhaseRow)
    .where(
      and(
        eq(earlierPhaseRow.profileId, statusRow.profileId),
        sql`(${earlierPhaseRow.createdAt}, ${earlierPhaseRow.id}) < (${statusRow.createdAt}, ${statusRow.id})`,
        notInArray(earlierPhaseRow.status, [
          ARCHIVED_PROJECT_STATUS,
          ON_HOLD_PROJECT_STATUS,
        ]),
      ),
    )
    .orderBy(desc(earlierPhaseRow.createdAt), desc(earlierPhaseRow.id))
    .limit(1);

  // A restore is a row with no update right after an archive. A resume is the
  // phase the project had, right after a hold; another phase is a move.
  const statusChanges = db
    .select(
      eventColumns({
        key: sql`'status:' || ${statusRow.id}`,
        type: sql`case
          when ${statusRow.status} = ${ARCHIVED_PROJECT_STATUS} then 'archived'
          when ${statusRow.postId} is null and (${previousStatus}) = ${ARCHIVED_PROJECT_STATUS} then 'restored'
          when ${statusRow.status} = ${ON_HOLD_PROJECT_STATUS} then 'put_on_hold'
          when (${previousStatus}) = ${ON_HOLD_PROJECT_STATUS}
            and ${statusRow.status} = coalesce((${previousPhase}), ${firstPhaseId}) then 'resumed'
          else 'status_changed'
        end`,
        occurredAt: sql`${statusRow.createdAt}`,
        profileId: sql`${statusRow.createdByProfileId}`,
        stewardProfileIds: sql`null`,
        status: sql`${statusRow.status}`,
        note: sql`${posts.content}`,
      }),
    )
    .from(statusRow)
    .leftJoin(
      posts,
      and(
        eq(posts.id, statusRow.postId),
        isProjectAdmin
          ? undefined
          : postModerationFilter(posts, actorProfileId),
      ),
    )
    .where(
      and(eq(statusRow.profileId, profileId), isNotNull(statusRow.createdAt)),
    );

  return unionAll(
    proposalSubmitted,
    proposalSelected,
    created,
    stewardAsked,
    stewardJoined,
    stewardRemoved,
    statusChanges,
  ).as('project_history');
};

const eventColumns = ({
  key,
  type,
  occurredAt,
  profileId,
  stewardProfileIds = sql`null`,
  status = sql`null`,
  note = sql`null`,
  proposalId = sql`null`,
  voteCount = sql`null`,
}: {
  key: SQL;
  type: SQL;
  occurredAt: SQL;
  profileId: SQL;
  stewardProfileIds?: SQL;
  status?: SQL;
  note?: SQL;
  proposalId?: SQL;
  voteCount?: SQL;
}) => ({
  eventKey: sql<string>`(${key})::text`.as('event_key'),
  type: sql<ProjectHistoryEventType>`(${type})::text`.as('type'),
  occurredAt: sql<string>`(${occurredAt})::timestamptz`.as('occurred_at'),
  profileId: sql<string | null>`(${profileId})::uuid`.as('profile_id'),
  stewardProfileIds: sql<string[] | null>`(${stewardProfileIds})::uuid[]`.as(
    'steward_profile_ids',
  ),
  status: sql<string | null>`(${status})::text`.as('status'),
  note: sql<string | null>`(${note})::text`.as('note'),
  proposalId: sql<string | null>`(${proposalId})::uuid`.as('proposal_id'),
  voteCount: sql<number | null>`(${voteCount})::int`.as('vote_count'),
});
