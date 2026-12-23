import { db } from '@op/db/client';
import {
  EntityType,
  activities,
  posts,
  postsToProfiles,
  profiles,
  proposals,
} from '@op/db/schema';
import {
  type Column,
  type SQL,
  and,
  eq,
  exists,
  isNull,
  notExists,
  sql,
} from 'drizzle-orm';

import { noActiveModerationFlag } from '../moderation/moderationVisibility';

type VisibilityRule = (id: Column) => SQL;

const liveProposal = (profileId: Column): SQL =>
  exists(
    db
      .select({ id: proposals.id })
      .from(proposals)
      .where(
        and(
          eq(proposals.profileId, profileId),
          isNull(proposals.deletedAt),
          isNull(proposals.moderationDetachedAt),
        ),
      ),
  );

const notInRemovedProposalThread: VisibilityRule = (id) =>
  notExists(
    db
      .select({ profileId: postsToProfiles.profileId })
      .from(postsToProfiles)
      .innerJoin(profiles, eq(profiles.id, postsToProfiles.profileId))
      .where(
        and(
          eq(postsToProfiles.postId, id),
          eq(profiles.type, EntityType.PROPOSAL),
          sql`not ${liveProposal(profiles.id)}`,
        ),
      ),
  );

const visiblePost: VisibilityRule = (id) =>
  sql`(${exists(db.select({ id: posts.id }).from(posts).where(eq(posts.id, id)))} and ${noActiveModerationFlag('post', id)} and ${notInRemovedProposalThread(id)})`;

const objectRules: Record<string, VisibilityRule> = {
  post: visiblePost,
};

const targetRules: Record<string, VisibilityRule> = {
  post: visiblePost,
  proposal: (id) =>
    exists(
      db
        .select({ id: proposals.id })
        .from(proposals)
        .where(
          and(
            eq(proposals.id, id),
            isNull(proposals.deletedAt),
            isNull(proposals.moderationDetachedAt),
          ),
        ),
    ),
};

const ruleClauses = (
  typeColumn: Column,
  idColumn: Column,
  rules: Record<string, VisibilityRule>,
): Array<SQL> =>
  Object.entries(rules).map(
    ([type, rule]) =>
      sql`(${typeColumn} is distinct from ${type} or ${rule(idColumn)})`,
  );

export const hasVisibleSource = (): SQL =>
  sql`(${sql.join(
    [
      ...ruleClauses(activities.objectType, activities.objectId, objectRules),
      ...ruleClauses(activities.targetType, activities.targetId, targetRules),
    ],
    sql` and `,
  )})`;
