import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { toAccountContact } from '../profile/schemas/accountContact';
import { withAccountContact } from '../profile/withAccountContact';
import { assertCategoryReviewerAdmin } from './categoryReviewerHelpers';
import { getEligibleReviewerProfileIds } from './getEligibleReviewerProfileIds';
import { getReviewerRedactor } from './reviewerPseudonyms';
import type { EligibleReviewerSchema } from './schemas/reviews';

/** Picker row shape, derived from the API encoder so the two can't drift. */
export type EligibleReviewer = EligibleReviewerSchema;

/**
 * Display data (name/slug/avatar/account contact) for every profile currently holding the
 * REVIEW capability on the decision — the candidate set for the category
 * reviewer picker (PR 7, assign-only). Purpose-built for the combobox: it does
 * NOT reuse the unfiltered Participants list, so only role-holders can be added
 * to a category's scope (scope ≠ capability, Decision 7). Admin-gated. Results
 * are ordered by the name the admin sees. Category-level exclusion of already-assigned
 * reviewers is done client-side by the card so the same candidate set serves
 * every category.
 */
export async function listEligibleReviewers({
  processInstanceId,
  search,
  user,
}: {
  processInstanceId: string;
  search?: string;
  user: User;
}): Promise<EligibleReviewer[]> {
  const instance = await assertCategoryReviewerAdmin({
    processInstanceId,
    user,
  });

  if (!instance.profileId) {
    return [];
  }

  const eligibleIds = await getEligibleReviewerProfileIds({
    decisionProfileId: instance.profileId,
  });

  if (eligibleIds.length === 0) {
    return [];
  }

  const trimmed = search?.trim();
  const searchPattern =
    trimmed && trimmed.length >= 2 ? `%${trimmed}%` : undefined;

  const [rows, redactor] = await Promise.all([
    db.query.profiles.findMany({
      columns: {
        id: true,
        name: true,
        slug: true,
        avatarImageId: true,
      },
      with: withAccountContact,
      where: {
        id: { in: eligibleIds },
        ...(searchPattern && { name: { ilike: searchPattern } }),
      },
    }),
    getReviewerRedactor(instance.profileId, eligibleIds),
  ]);

  // A name match would find an anonymous reviewer by their real name.
  return rows
    .filter((row) => !searchPattern || !redactor.isAnonymous(row.id))
    .map(({ account, ...reviewer }) => ({
      ...redactor.redact(reviewer),
      contact: redactor.isAnonymous(reviewer.id)
        ? null
        : toAccountContact(account?.authUser),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
