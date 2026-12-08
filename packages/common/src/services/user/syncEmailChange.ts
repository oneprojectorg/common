import { invalidate } from '@op/cache';
import { and, db, eq, ne, notExists, sql } from '@op/db/client';
import { allowList, authUsers, users } from '@op/db/schema';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError } from '../../utils/error';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type MovedEmail = { authUserId: string; previousEmail: string | null };

const MAX_DISPLACEMENT_DEPTH = 3;

export const syncEmailChange = async ({
  authUserId,
  email,
}: {
  authUserId: string;
  email: string;
}): Promise<void> => {
  const movedEmails = await db.transaction((tx) =>
    moveUserEmail({ tx, authUserId, email: email.toLowerCase(), depth: 0 }),
  );

  await Promise.all(
    movedEmails.flatMap(({ authUserId: movedAuthUserId, previousEmail }) => [
      invalidate({ type: 'user', params: [movedAuthUserId] }),
      previousEmail
        ? invalidate({ type: 'allowList', params: [previousEmail] })
        : null,
    ]),
  );
};

const moveUserEmail = async ({
  tx,
  authUserId,
  email,
  depth,
}: {
  tx: Transaction;
  authUserId: string;
  email: string;
  depth: number;
}): Promise<MovedEmail[]> => {
  const [user] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .for('update');

  if (!user) {
    throw new NotFoundError('User', authUserId);
  }

  const previousEmail = user.email?.toLowerCase() ?? null;
  if (previousEmail === email) {
    return [];
  }

  const movedEmails = await releaseEmail({ tx, authUserId, email, depth });

  await tx.update(users).set({ email }).where(eq(users.authUserId, authUserId));

  if (previousEmail) {
    await moveAllowListRows({ tx, from: previousEmail, to: email });
  }

  return [...movedEmails, { authUserId, previousEmail }];
};

// GoTrue keeps auth emails unique, so another users row with this email is
// stale: its user changed their email and has not synced yet.
const releaseEmail = async ({
  tx,
  authUserId,
  email,
  depth,
}: {
  tx: Transaction;
  authUserId: string;
  email: string;
  depth: number;
}): Promise<MovedEmail[]> => {
  const holderAuth = alias(authUsers, 'holder_auth');
  const holders = await tx
    .select({ authUserId: users.authUserId, authEmail: holderAuth.email })
    .from(users)
    .innerJoin(holderAuth, eq(holderAuth.id, users.authUserId))
    .where(and(eq(users.email, email), ne(users.authUserId, authUserId)));

  const movedEmails: MovedEmail[] = [];

  for (const holder of holders) {
    const holderEmail = holder.authEmail?.toLowerCase() ?? null;

    if (holderEmail && depth < MAX_DISPLACEMENT_DEPTH) {
      movedEmails.push(
        ...(await moveUserEmail({
          tx,
          authUserId: holder.authUserId,
          email: holderEmail,
          depth: depth + 1,
        })),
      );
      continue;
    }

    // With no address to follow, the holder's entries would pass to the new
    // owner of this email, so they are removed.
    await tx
      .update(users)
      .set({ email: null })
      .where(eq(users.authUserId, holder.authUserId));
    await tx.delete(allowList).where(eq(sql`lower(${allowList.email})`, email));
    movedEmails.push({ authUserId: holder.authUserId, previousEmail: email });
  }

  return movedEmails;
};

const moveAllowListRows = async ({
  tx,
  from,
  to,
}: {
  tx: Transaction;
  from: string;
  to: string;
}) => {
  const destination = alias(allowList, 'destination');

  await tx
    .update(allowList)
    .set({ email: to })
    .where(
      and(
        eq(sql`lower(${allowList.email})`, from),
        notExists(
          tx
            .select({ id: destination.id })
            .from(destination)
            .where(
              and(
                eq(sql`lower(${destination.email})`, to),
                sql`${destination.organizationId} IS NOT DISTINCT FROM ${allowList.organizationId}`,
              ),
            ),
        ),
      ),
    );

  await tx.delete(allowList).where(eq(sql`lower(${allowList.email})`, from));
};
