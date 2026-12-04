import type { PhaseRules } from '../schemas/types';
import type { ProposalTemplateSchema } from '../types';
import { isDevelopPhase, isReviewPhase, isSubmitPhase } from './phaseSettings';
import { isProposalFormValid } from './proposalFormValidity';

export { PROPOSAL_TITLE_FIELD } from './proposalFormValidity';

type FieldsTemplate = { properties?: Record<string, unknown> } | undefined;

/**
 * `proposalForm` is the form the phase's proposals are written under, its
 * form row included; read only when the phase collects proposals.
 */
export function isPhaseReady({
  phase,
  decision,
  proposalForm,
}: {
  phase: {
    startDate?: string | null;
    endDate?: string | null;
    rules?: PhaseRules;
    rubricTemplate?: FieldsTemplate;
  };
  decision: { rubricTemplate?: FieldsTemplate };
  proposalForm: ProposalTemplateSchema | null | undefined;
}): boolean {
  if (!phase.startDate || !phase.endDate) {
    return false;
  }

  if (
    isReviewPhase(phase) &&
    !hasFields(phase.rubricTemplate ?? decision.rubricTemplate)
  ) {
    return false;
  }

  if (
    (isSubmitPhase(phase) || isDevelopPhase(phase)) &&
    !isProposalFormValid(proposalForm)
  ) {
    return false;
  }

  return true;
}

function hasFields(template: FieldsTemplate): boolean {
  return Object.keys(template?.properties ?? {}).length > 0;
}
