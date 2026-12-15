import { refuseDecisionViewer } from '@/utils/refuseDecisionViewer';
import type { DecisionAccess } from '@op/api/encoders';
import { createClient } from '@op/api/serverClient';
import { CommonError } from '@op/common';
import { notFound } from 'next/navigation';

export interface ReviewAssignmentsPageContext {
  processInstanceId: string;
  phaseId: string;
  access: DecisionAccess;
  /** Owning profile slug; `ProposalSheetRoute` needs it for the legacy route. */
  ownerSlug: string;
}

/** The admin gate both screens share. */
export async function loadReviewAssignmentsPage(
  slug: string,
): Promise<ReviewAssignmentsPageContext> {
  const client = await createClient();

  let decisionProfile;
  try {
    decisionProfile = await client.decision.getDecisionBySlug({ slug });
  } catch (error) {
    await interruptForCommonError(error);
    throw error;
  }

  if (!decisionProfile?.processInstance) {
    notFound();
  }

  const access = decisionProfile.processInstance.access;
  if (!access?.admin) {
    return refuseDecisionViewer();
  }

  const ownerSlug = decisionProfile.processInstance.owner?.slug;
  if (!ownerSlug) {
    notFound();
  }

  // A stateless instance has no phase to assign in.
  const phaseId = decisionProfile.processInstance.currentStateId;
  if (!phaseId) {
    return refuseDecisionViewer();
  }

  return {
    processInstanceId: decisionProfile.processInstance.id,
    phaseId,
    access,
    ownerSlug,
  };
}

// 401 joins 403 so an anonymous SSR pass is refused, not a 500.
async function interruptForCommonError(error: unknown): Promise<void> {
  const cause = error instanceof Error ? error.cause : null;
  if (!(cause instanceof CommonError)) {
    return;
  }
  if (cause.statusCode === 401 || cause.statusCode === 403) {
    return refuseDecisionViewer();
  }
  if (cause.statusCode === 404 || cause.statusCode === 400) {
    notFound();
  }
}
