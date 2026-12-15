import { activities, notifications } from '@op/db/schema';
import { type SQL, sql } from 'drizzle-orm';

import {
  COMMENT_POSTED,
  PROPOSAL_COMMENT_POSTED,
  REACTION_ADDED,
} from './views';

// Comments and reactions on one target collapse into one row while unread.
// One mark-read stamps one read_at on every row it reads, so a group read
// together stays whole, and the next unread row starts a new group.
const GROUPED_VERBS = [PROPOSAL_COMMENT_POSTED, COMMENT_POSTED, REACTION_ADDED];

export const notificationGroupKey = (): SQL<string> =>
  sql<string>`case when ${activities.verb} in (${sql.join(
    GROUPED_VERBS.map((verb) => sql`${verb}`),
    sql`, `,
  )}) and ${activities.targetId} is not null then concat_ws(':', ${activities.verb}, ${activities.targetType}, ${activities.targetId}, coalesce(${notifications.readAt}::text, 'unread')) else ${notifications.id}::text end`;
