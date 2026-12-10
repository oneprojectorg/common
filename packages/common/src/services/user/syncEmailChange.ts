import { invalidate } from '@op/cache';
import { and, db, eq, inArray, like, notExists, sql } from '@op/db/client';
import { allowList, authUsers, users } from '@op/db/schema';
import { alias } from 'drizzle-orm/pg-core';

import { NotFoundError } from '../../utils/error';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

type EmailMove = {
  authUserId: string;
  previousEmail: string | null;
  targetEmail: string | null;
};

const PARKED_EMAIL_PREFIX = 'moving:';

export const syncEmailChange = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<void> => {
  const moves = await db.transaction(async (tx) => {
    const changedMoves = (await collectEmailMoves({ tx, authUserId })).filter(
      (move) => move.previousEmail !== move.targetEmail,
    );

    if (changedMoves.length > 0) {
      await moveAllowListRows({ tx, moves: changedMoves });
      await moveUserEmails({ tx, moves: changedMoves });
    }

    return changedMoves;
  });

  const evictedEmails = new Set(
    moves.flatMap((move) => [move.previousEmail, move.targetEmail]),
  );
  evictedEmails.delete(null);

  await Promise.all([
    ...moves.map((move) =>
      invalidate({ type: 'user', params: [move.authUserId] }),
    ),
    ...[...evictedEmails].map((evictedEmail) =>
      invalidate({ type: 'allowList', params: [evictedEmail] }),
    ),
  ]);
};

// GoTrue keeps auth emails unique, so a users row that holds a target email
// belongs to a user who changed their email and has not synced. That user
// moves to their own auth email, which can displace another user in turn.
const collectEmailMoves = async ({
  tx,
  authUserId,
}: {
  tx: Transaction;
  authUserId: string;
}): Promise<EmailMove[]> => {
  const [caller] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .for('update');

  if (!caller) {
    throw new NotFoundError('User', authUserId);
  }

  // Read after the lock, so a sync that waited on a newer one sees its result.
  const callerAuthEmails = await readAuthEmails({
    tx,
    authUserIds: [authUserId],
  });
  const callerEmail = callerAuthEmails.get(authUserId) ?? null;
  if (!callerEmail) {
    return [];
  }

  const moves = new Map<string, EmailMove>([
    [
      authUserId,
      {
        authUserId,
        previousEmail: caller.email?.toLowerCase() ?? null,
        targetEmail: callerEmail,
      },
    ],
  ]);

  let targetEmails = [callerEmail];

  while (targetEmails.length > 0) {
    const holders = (
      await tx
        .select({ authUserId: users.authUserId, email: users.email })
        .from(users)
        .where(inArray(users.email, targetEmails))
        .for('update')
    ).filter((holder) => !moves.has(holder.authUserId));

    const holderAuthEmails = await readAuthEmails({
      tx,
      authUserIds: holders.map((holder) => holder.authUserId),
    });

    targetEmails = [];

    for (const holder of holders) {
      const targetEmail = holderAuthEmails.get(holder.authUserId) ?? null;
      moves.set(holder.authUserId, {
        authUserId: holder.authUserId,
        previousEmail: holder.email?.toLowerCase() ?? null,
        targetEmail,
      });

      if (targetEmail) {
        targetEmails.push(targetEmail);
      }
    }
  }

  return [...moves.values()];
};

const readAuthEmails = async ({
  tx,
  authUserIds,
}: {
  tx: Transaction;
  authUserIds: string[];
}): Promise<Map<string, string>> => {
  if (authUserIds.length === 0) {
    return new Map();
  }

  const rows = await tx
    .select({ id: authUsers.id, email: authUsers.email })
    .from(authUsers)
    .where(inArray(authUsers.id, authUserIds));

  return new Map(
    rows.flatMap((row) =>
      row.email ? [[row.id, row.email.toLowerCase()]] : [],
    ),
  );
};

// Every moving row is parked on a unique address first, so a swap or a chain
// never meets the (email, organization_id) index or a row still to move.
const moveAllowListRows = async ({
  tx,
  moves,
}: {
  tx: Transaction;
  moves: EmailMove[];
}) => {
  const previousEmails = moves.flatMap((move) =>
    move.previousEmail ? [move.previousEmail] : [],
  );
  if (previousEmails.length === 0) {
    return;
  }

  const rows = await tx
    .select({ id: allowList.id, email: allowList.email })
    .from(allowList)
    .where(inArray(sql`lower(${allowList.email})`, previousEmails));
  if (rows.length === 0) {
    return;
  }

  const rowIds = rows.map((row) => row.id);

  await tx
    .update(allowList)
    .set({ email: sql`${PARKED_EMAIL_PREFIX} || ${allowList.id}` })
    .where(inArray(allowList.id, rowIds));

  const destination = alias(allowList, 'destination');

  for (const move of moves) {
    if (!move.previousEmail || !move.targetEmail) {
      continue;
    }

    const movingIds = rows
      .filter((row) => row.email.toLowerCase() === move.previousEmail)
      .map((row) => row.id);
    if (movingIds.length === 0) {
      continue;
    }

    await tx
      .update(allowList)
      .set({ email: move.targetEmail })
      .where(
        and(
          inArray(allowList.id, movingIds),
          notExists(
            tx
              .select({ id: destination.id })
              .from(destination)
              .where(
                and(
                  eq(sql`lower(${destination.email})`, move.targetEmail),
                  sql`${destination.organizationId} IS NOT DISTINCT FROM ${allowList.organizationId}`,
                ),
              ),
          ),
        ),
      );
  }

  // Left parked: duplicates of a row already at the target, and the rows of a
  // user with no auth email, which would otherwise pass to the next owner.
  await tx
    .delete(allowList)
    .where(
      and(
        inArray(allowList.id, rowIds),
        like(allowList.email, `${PARKED_EMAIL_PREFIX}%`),
      ),
    );
};

const moveUserEmails = async ({
  tx,
  moves,
}: {
  tx: Transaction;
  moves: EmailMove[];
}) => {
  await tx
    .update(users)
    .set({ email: null })
    .where(
      inArray(
        users.authUserId,
        moves.map((move) => move.authUserId),
      ),
    );

  for (const move of moves) {
    if (move.targetEmail) {
      await tx
        .update(users)
        .set({ email: move.targetEmail })
        .where(eq(users.authUserId, move.authUserId));
    }
  }
};
