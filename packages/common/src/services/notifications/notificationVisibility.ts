import { db } from '@op/db/client';
import { activities, postReactions, posts, proposals } from '@op/db/schema';
import {
  type Column,
  type SQL,
  and,
  eq,
  exists,
  isNull,
  sql,
} from 'drizzle-orm';

import { noActiveModerationFlag } from '../moderation/moderationVisibility';

type VisibilityRule = (id: Column) => SQL;

const visiblePost: VisibilityRule = (id) =>
  sql`(${exists(db.select({ id: posts.id }).from(posts).where(eq(posts.id, id)))} and ${noActiveModerationFlag('post', id)})`;

const objectRules: Record<string, VisibilityRule> = {
  post: visiblePost,
  postReaction: (id) =>
    exists(
      db
        .select({ id: postReactions.id })
        .from(postReactions)
        .where(eq(postReactions.id, id)),
    ),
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
