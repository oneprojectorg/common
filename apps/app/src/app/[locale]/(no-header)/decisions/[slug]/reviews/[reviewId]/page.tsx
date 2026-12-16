import { interruptForDecisionError } from '@/utils/interruptForDecisionError';
import { createClient } from '@op/api/serverClient';
import type { Metadata } from 'next';

import { getTranslations } from '@/lib/i18n';

import { ReviewLayout } from '@/components/decisions/Review/ReviewLayout';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; reviewId: string; locale: string }>;
}): Promise<Metadata> {
  const { slug, reviewId, locale } = await params;

  try {
    const [client, t] = await Promise.all([
      createClient(),
      getTranslations({ locale }),
    ]);
    const [assignment, decisionProfile] = await Promise.all([
      client.decision.getReviewAssignment({ assignmentId: reviewId }),
      client.decision.getDecisionBySlug({ slug }),
    ]);

    const reviewedProposal = assignment?.assignment?.proposal;
    if (!reviewedProposal) {
      return {};
    }
    const proposalTitle =
      reviewedProposal.profile?.name ||
      t('decisions.proposals.untitledProposal');

    const reviewLabel = t('decisions.reviewPageTitle', {
      title: proposalTitle,
    });
    const decisionName = decisionProfile?.name;
    return {
      title: decisionName ? `${reviewLabel} | ${decisionName}` : reviewLabel,
    };
  } catch (error) {
    // Auth failures interrupt; anything else falls through to empty metadata.
    await interruptForDecisionError(error);
    return {};
  }
}

export default async function ReviewProposalPage({
  params,
}: {
  params: Promise<{ slug: string; reviewId: string }>;
}) {
  const { slug: decisionSlug, reviewId: assignmentId } = await params;

  return (
    <ReviewLayout decisionSlug={decisionSlug} assignmentId={assignmentId} />
  );
}
