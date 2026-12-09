import { activities } from '@op/db/schema';
import { type SQL, ne, or } from 'drizzle-orm';

import { noActiveModerationFlag } from '../moderation/moderationVisibility';

export const hasVisibleSource = (): SQL =>
  or(
    ne(activities.objectType, 'post'),
    noActiveModerationFlag('post', activities.objectId),
  )!;
