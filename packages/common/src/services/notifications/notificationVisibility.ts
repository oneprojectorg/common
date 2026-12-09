import { db } from '@op/db/client';
import { activities, posts, proposals } from '@op/db/schema';
import { type SQL, and, eq, exists, isNull, or, sql } from 'drizzle-orm';

import { noActiveModerationFlag } from '../moderation/moderationVisibility';

export const hasVisibleSource = (): SQL =>
  and(
    or(
      sql`${activities.objectType} is distinct from 'post'`,
      and(
        exists(
          db
            .select({ id: posts.id })
            .from(posts)
            .where(eq(posts.id, activities.objectId)),
        ),
        noActiveModerationFlag('post', activities.objectId),
      ),
    ),
    or(
      sql`${activities.targetType} is distinct from 'proposal'`,
      exists(
        db
          .select({ id: proposals.id })
          .from(proposals)
          .where(
            and(
              eq(proposals.id, activities.targetId),
              isNull(proposals.deletedAt),
              isNull(proposals.moderationDetachedAt),
            ),
          ),
      ),
    ),
  )!;
