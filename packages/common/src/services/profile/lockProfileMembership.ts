import type { TransactionType } from '@op/db/client';
import { sql } from 'drizzle-orm';

// profile_users has no unique key on (profile_id, auth_user_id), so two
// concurrent accepts must serialize here before each checks for a membership.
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
    sql`SELECT pg_advisory_xact_lock(hashtext(${`profile_users:${profileId}:${authUserId}`}))`,
  );
};
