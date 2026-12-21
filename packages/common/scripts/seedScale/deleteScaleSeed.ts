import { db } from '@op/db';
import {
  allowList,
  authUsers,
  collaborationDocuments,
  decisionProcesses,
  locations,
  organizations,
  processInstances,
  proposalCategories,
  proposalHistory,
  proposals,
  profiles,
  taxonomies,
  taxonomyTerms,
  users,
} from '@op/db/schema';
import type { SupabaseClient } from '@supabase/supabase-js';
import { and, eq, inArray, like, notExists, sql } from 'drizzle-orm';

import {
  INSTANCE_SLUG,
  ORGANIZATION_SLUG,
  PROCESS_NAME,
  SEED_EMAILS,
  TAXONOMY_MARKER,
  TERM_MARKER,
} from './setup';

/**
 * Deletes everything a scale seed run made, also after a run that failed
 * part way: the decision with its proposals, documents, versions and history,
 * the process, the shared places, the category terms it made, the
 * organization and the users.
 */
export async function deleteScaleSeed({
  supabase,
}: {
  supabase: SupabaseClient;
}): Promise<void> {
  const seedAuthUsers = await db
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(inArray(authUsers.email, SEED_EMAILS));
  const authUserIds = seedAuthUsers.map((user) => user.id);
  const seedUsers =
    authUserIds.length > 0
      ? await db
          .select({ profileId: users.profileId })
          .from(users)
          .where(inArray(users.authUserId, authUserIds))
      : [];
  const userProfileIds = seedUsers.flatMap((user) =>
    user.profileId ? [user.profileId] : [],
  );

  await db.transaction(async (tx) => {
    const [instanceProfile] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.slug, INSTANCE_SLUG));

    if (instanceProfile) {
      const instanceIds = tx
        .select({ id: processInstances.id })
        .from(processInstances)
        .where(eq(processInstances.profileId, instanceProfile.id));
      const proposalRows = await tx
        .select({ profileId: proposals.profileId })
        .from(proposals)
        .where(inArray(proposals.processInstanceId, instanceIds));

      await tx.delete(collaborationDocuments).where(
        inArray(
          collaborationDocuments.name,
          tx
            .select({
              name: sql<string>`${proposals.proposalData} ->> 'collaborationDocId'`,
            })
            .from(proposals)
            .where(inArray(proposals.processInstanceId, instanceIds)),
        ),
      );
      await tx
        .delete(proposalHistory)
        .where(inArray(proposalHistory.processInstanceId, instanceIds));
      await tx
        .delete(proposals)
        .where(inArray(proposals.processInstanceId, instanceIds));
      if (proposalRows.length > 0) {
        await tx.delete(profiles).where(
          inArray(
            profiles.id,
            proposalRows.map((row) => row.profileId),
          ),
        );
      }
      await tx
        .delete(processInstances)
        .where(eq(processInstances.profileId, instanceProfile.id));
      await tx.delete(profiles).where(eq(profiles.id, instanceProfile.id));
    }

    await tx
      .delete(decisionProcesses)
      .where(eq(decisionProcesses.name, PROCESS_NAME));
    await tx
      .delete(locations)
      .where(like(locations.placeId, 'scale-seed-place:%'));
    await tx
      .delete(taxonomyTerms)
      .where(
        and(
          sql`${taxonomyTerms.data} @> ${JSON.stringify(TERM_MARKER)}::jsonb`,
          notExists(
            tx
              .select({ id: proposalCategories.proposalId })
              .from(proposalCategories)
              .where(eq(proposalCategories.taxonomyTermId, taxonomyTerms.id)),
          ),
        ),
      );
    await tx
      .delete(taxonomies)
      .where(
        and(
          eq(taxonomies.namespaceUri, TAXONOMY_MARKER),
          notExists(
            tx
              .select({ id: taxonomyTerms.id })
              .from(taxonomyTerms)
              .where(eq(taxonomyTerms.taxonomyId, taxonomies.id)),
          ),
        ),
      );

    const [organizationProfile] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.slug, ORGANIZATION_SLUG));
    if (organizationProfile) {
      await tx
        .delete(organizations)
        .where(eq(organizations.profileId, organizationProfile.id));
      await tx.delete(profiles).where(eq(profiles.id, organizationProfile.id));
    }

    await tx.delete(allowList).where(inArray(allowList.email, SEED_EMAILS));
  });

  for (const authUserId of authUserIds) {
    const { error } = await supabase.auth.admin.deleteUser(authUserId);
    if (error) {
      throw new Error(`Failed to delete auth user: ${error.message}`);
    }
  }
  if (userProfileIds.length > 0) {
    await db.delete(profiles).where(inArray(profiles.id, userProfileIds));
  }
}
