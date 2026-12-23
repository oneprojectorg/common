import { type TransactionType, sql } from '@op/db/client';

/**
 * Serializes the accepts that can add one person to one profile.
 * `profile_users` has no unique index on (profile_id, auth_user_id), so two
 * concurrent accepts that each read "not a member" would both insert. The
 * caller reads the membership after it takes the lock, in the same transaction.
 */
export const lockProfileMembership = async ({
  tx,
  profileId,
  authUserId,
}: {
  tx: TransactionType;
  profileId: string;
  authUserId: string;
}): Promise<void> => {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`profile_membership:${profileId}:${authUserId}`}))`,
  );
};
