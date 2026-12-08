import { invalidate } from '@op/cache';
import { and, db, eq, ne, notExists, sql } from '@op/db/client';
import { allowList, users } from '@op/db/schema';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError } from '../../utils/error';

export const syncEmailChange = async ({
  authUserId,
  email,
}: {
  authUserId: string;
  email: string;
}): Promise<void> => {
  const newEmail = email.toLowerCase();

  const previousEmail = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({ email: users.email })
      .from(users)
      .where(eq(users.authUserId, authUserId))
      .for('update');

    if (!user) {
      throw new NotFoundError('User', authUserId);
    }

    const previous = user.email?.toLowerCase() ?? null;
    if (previous === newEmail) {
      return null;
    }

    // GoTrue keeps auth emails unique, so another row with this email is stale.
    await tx
      .update(users)
      .set({ email: null })
      .where(and(eq(users.email, newEmail), ne(users.authUserId, authUserId)));

    await tx
      .update(users)
      .set({ email: newEmail })
      .where(eq(users.authUserId, authUserId));

    if (previous) {
      const destination = alias(allowList, 'destination');

      await tx
        .update(allowList)
        .set({ email: newEmail })
        .where(
          and(
            eq(sql`lower(${allowList.email})`, previous),
            notExists(
              tx
                .select({ id: destination.id })
                .from(destination)
                .where(
                  and(
                    eq(sql`lower(${destination.email})`, newEmail),
                    sql`${destination.organizationId} IS NOT DISTINCT FROM ${allowList.organizationId}`,
                  ),
                ),
            ),
          ),
        );

      await tx
        .delete(allowList)
        .where(eq(sql`lower(${allowList.email})`, previous));
    }

    return previous;
  });

  await Promise.all([
    invalidate({ type: 'user', params: [authUserId] }),
    previousEmail
      ? invalidate({ type: 'allowList', params: [previousEmail] })
      : null,
  ]);
};
