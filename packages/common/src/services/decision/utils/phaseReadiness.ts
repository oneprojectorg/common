import type { PhaseFormSchemaLink } from '../schemas/phaseFormSchemas';
import type { PhaseRules } from '../schemas/types';
import type { FormJsonSchema } from '../types';
import { findPhaseFormSchemaLink } from './getPhaseFormSchemaId';
import { collectsProposals, isReviewPhase } from './phaseSettings';
import { isProposalFormValid } from './proposalFormValidity';

type FieldsTemplate = { properties?: Record<string, unknown> } | undefined;

/**
 * `proposalForm` is the form the phase's proposals are written under, its
 * form row included; read only when the phase collects proposals.
 */
export function isPhaseReady({
  phase,
  proposalForm,
}: {
  phase: {
    startDate?: string | null;
    endDate?: string | null;
    rules?: PhaseRules;
    formSchemas?: readonly PhaseFormSchemaLink[];
  };
  proposalForm: FormJsonSchema | null | undefined;
}): boolean {
  if (!phase.startDate || !phase.endDate) {
    return false;
  }

  if (
    isReviewPhase(phase) &&
    !hasFields(findPhaseFormSchemaLink({ phase, type: 'review' })?.schema)
  ) {
    return false;
  }

  if (collectsProposals(phase) && !isProposalFormValid(proposalForm)) {
    return false;
  }

  return true;
}

function hasFields(template: FieldsTemplate): boolean {
  return Object.keys(template?.properties ?? {}).length > 0;
}
