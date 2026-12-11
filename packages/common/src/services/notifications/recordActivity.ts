import { db } from '@op/db/client';
import { type Activity, activities } from '@op/db/schema';
import { eq } from 'drizzle-orm';

import type { ActivityDraft } from './verbs/types';

export const recordActivity = async ({
  idempotencyKey,
  verb,
  draft,
}: {
  idempotencyKey: string;
  verb: string;
  draft: ActivityDraft;
}): Promise<Activity | null> => {
  const [inserted] = await db
    .insert(activities)
    .values({ idempotencyKey, verb, ...draft })
    .onConflictDoNothing({ target: activities.idempotencyKey })
    .returning();

  if (inserted) {
    return inserted;
  }

  const [existing] = await db
    .select()
    .from(activities)
    .where(eq(activities.idempotencyKey, idempotencyKey))
    .limit(1);

  return existing ?? null;
};

export const recordVerbActivity = async <TPayload, TContext>({
  definition,
  payload,
  idempotencyKey,
}: {
  definition: {
    verb: string;
    load: (payload: TPayload) => Promise<TContext | null>;
    buildActivity: (context: TContext, payload: TPayload) => ActivityDraft;
  };
  payload: TPayload;
  idempotencyKey: string;
}): Promise<{ activity: Activity; context: TContext } | null> => {
  const context = await definition.load(payload);

  if (!context) {
    return null;
  }

  const activity = await recordActivity({
    idempotencyKey,
    verb: definition.verb,
    draft: definition.buildActivity(context, payload),
  });

  if (!activity) {
    return null;
  }

  return { activity, context };
};
