import { ProcessStatus } from '@op/db/schema';

import { NotFoundError } from '../../../utils';
import { countBallotProposals } from '../countBallotProposals';
import { getDecisionBySlug } from '../getDecisionBySlug';
import {
  type CurrentPhaseSummary,
  summarizeCurrentPhase,
} from '../summarizeCurrentPhase';
import { findVoterEnrolment, isVoterEnrolled } from '../voterEnrolment';

export interface SmsDecisionDescription extends CurrentPhaseSummary {
  name: string;
  slug: string;
  proposalCount: number;
}

export async function getSmsDecisionDescription({
  authUserId,
  decisionSlug,
}: {
  authUserId: string;
  decisionSlug: string;
}): Promise<SmsDecisionDescription> {
  const { name, slug, processInstance } = await getDecisionBySlug({
    user: { id: authUserId },
    slug: decisionSlug,
    admitSignedInAccounts: false,
  });

  if (processInstance.status !== ProcessStatus.PUBLISHED) {
    throw new NotFoundError('Decision', decisionSlug);
  }

  const { id, instanceData, currentStateId, phases } = processInstance;
  const enrolment = await findVoterEnrolment({
    processInstanceId: id,
    authUserId,
  });
  const proposalCount = await countBallotProposals({
    instance: { id, instanceData, currentStateId },
    taxonomyTermId: isVoterEnrolled(enrolment)
      ? (enrolment?.taxonomyTermId ?? null)
      : null,
  });

  return {
    name,
    slug,
    proposalCount,
    ...summarizeCurrentPhase({ phases, currentStateId }),
  };
}
