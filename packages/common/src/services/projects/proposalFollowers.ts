import {
  type TransactionType,
  and,
  countDistinct,
  db,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from '@op/db/client';
import { ProfileRelationshipType, profileRelationships } from '@op/db/schema';

/**
 * How many profiles follow at least one of these proposals, each counted once.
 * The project made from them gets these followers.
 */
export const getProposalFollowerCount = async ({
  proposalProfileIds,
}: {
  proposalProfileIds: string[];
}): Promise<number> => {
  const [row] = await db
    .select({ count: countDistinct(profileRelationships.sourceProfileId) })
    .from(profileRelationships)
    .where(isProposalFollow({ proposalProfileIds }));

  return Number(row?.count ?? 0);
};

/**
 * Makes each profile that follows one of the proposals a follower of the new
 * project, once, inside the caller's transaction. Sends no event and no
 * notification: nobody pressed Follow.
 */
export const insertProjectFollowersFromProposals = async ({
  tx,
  projectProfileId,
  proposalProfileIds,
}: {
  tx: TransactionType;
  projectProfileId: string;
  proposalProfileIds: string[];
}): Promise<void> => {
  const followers = tx
    .selectDistinct({
      sourceProfileId: profileRelationships.sourceProfileId,
      targetProfileId: sql`${projectProfileId}::uuid`,
      relationshipType: sql`${ProfileRelationshipType.FOLLOWING}::profile_relationship_type`,
      pending: sql`false`,
    })
    .from(profileRelationships)
    .where(isProposalFollow({ proposalProfileIds }));

  await tx.execute(
    sql`insert into ${profileRelationships} (source_profile_id, target_profile_id, relationship_type, pending) ${followers} on conflict do nothing`,
  );
};

// A pending follow is a request, not a follow, so it does not move.
const isProposalFollow = ({
  proposalProfileIds,
}: {
  proposalProfileIds: string[];
}) =>
  and(
    inArray(profileRelationships.targetProfileId, proposalProfileIds),
    eq(
      profileRelationships.relationshipType,
      ProfileRelationshipType.FOLLOWING,
    ),
    or(
      isNull(profileRelationships.pending),
      eq(profileRelationships.pending, false),
    ),
  );
