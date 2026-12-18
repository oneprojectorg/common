import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';

import { getProcessCategories } from './getProcessCategories';
import { getReviewerRedactor } from './reviewerPseudonyms';
import type { ProcessCategory } from './schemas';

export interface CategoryReviewerProfile {
  /** The scope row id (stable handle for the removable chip). */
  scopeId: string;
  reviewerProfileId: string;
  phaseId: string | null;
  profile: {
    id: string;
    name: string;
    slug: string;
    avatarImageId: string | null;
    participantNumber?: number;
  };
}

export interface CategoryWithReviewers {
  category: ProcessCategory;
  reviewers: CategoryReviewerProfile[];
}

/**
 * Lists every category of a process instance with its reviewers. Zero-reviewer
 * categories are kept — the admin UI needs the "0 reviewers" state.
 * `getProcessCategories` runs the decisions READ check.
 */
export async function listCategoryReviewers({
  processInstanceId,
  phaseId,
  user,
}: {
  processInstanceId: string;
  phaseId?: string;
  user: User;
}): Promise<CategoryWithReviewers[]> {
  const categories = await getProcessCategories({ processInstanceId, user });

  if (categories.length === 0) {
    return [];
  }

  const [scopeRows, instance] = await Promise.all([
    db.query.categoryReviewers.findMany({
      where: {
        processInstanceId,
        phaseId: phaseId ?? { isNull: true },
      },
      columns: {
        id: true,
        reviewerProfileId: true,
        taxonomyTermId: true,
        phaseId: true,
      },
      with: {
        reviewer: {
          columns: {
            id: true,
            name: true,
            slug: true,
            avatarImageId: true,
          },
        },
      },
    }),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: { profileId: true },
    }),
  ]);
  const redactor = await getReviewerRedactor(
    instance?.profileId ?? null,
    scopeRows.map((row) => row.reviewerProfileId),
  );

  const reviewersByTermId = new Map<string, CategoryReviewerProfile[]>();
  for (const row of scopeRows) {
    const bucket = reviewersByTermId.get(row.taxonomyTermId) ?? [];
    bucket.push({
      scopeId: row.id,
      reviewerProfileId: redactor.shownId(row.reviewerProfileId),
      phaseId: row.phaseId,
      profile: redactor.redact({
        id: row.reviewer.id,
        name: row.reviewer.name,
        slug: row.reviewer.slug,
        avatarImageId: row.reviewer.avatarImageId,
      }),
    });
    reviewersByTermId.set(row.taxonomyTermId, bucket);
  }

  return categories.map((category) => ({
    category,
    reviewers: reviewersByTermId.get(category.id) ?? [],
  }));
}
