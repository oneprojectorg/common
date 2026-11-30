import type { ProcessInstance, Proposal } from '@op/db/schema';

import { CommonError, ValidationError } from '../../utils';
import { getFieldUnit, getUnitLabel, isSameUnit } from './fieldUnit';
import {
  type ProposalCostResult,
  ProposalCostUnavailableError,
  UnpriceableCostError,
  priceProposals,
} from './getProposalCosts';
import { parseProposalData } from './proposalDataSchema';
import { resolveProposalTemplates } from './resolveProposalTemplate';
import type { PhaseInstanceData } from './schemas/instanceData';
import type { PhaseProposalCosts } from './selectionPipeline/types';
import type { ProposalTemplateSchema } from './types';
import { getVoterCostField } from './utils/phaseSettings';

/**
 * Priced from the live documents, as ballots are, each proposal against its
 * own form. A proposal whose form does not price the cost field gets an error,
 * never a free pass. So does every proposal when the forms price the field in
 * different units: one budget cannot count them together.
 */
export async function getPhaseProposalCosts({
  instanceData,
  processId,
  phase,
  proposals,
}: {
  instanceData: ProcessInstance['instanceData'];
  processId: string | null;
  phase: PhaseInstanceData;
  proposals: Proposal[];
}): Promise<PhaseProposalCosts> {
  const voterCostField = getVoterCostField(phase);
  const templateOf = await resolveProposalTemplates({
    proposals,
    instance: { instanceData, processId },
  });

  const byTemplate = new Map<ProposalTemplateSchema | null, Proposal[]>();
  for (const proposal of proposals) {
    const template = templateOf(proposal.id);
    const group = byTemplate.get(template);
    if (group) {
      group.push(proposal);
    } else {
      byTemplate.set(template, [proposal]);
    }
  }

  const groups = [...byTemplate].map(([proposalTemplate, group]) => ({
    proposalTemplate,
    group,
    unit: getFieldUnit(proposalTemplate?.properties?.[voterCostField]),
  }));
  const units = groups.flatMap(({ unit }) => (unit ? [unit] : []));
  const [firstUnit] = units;
  const mixedUnits =
    firstUnit !== undefined &&
    units.some((unit) => !isSameUnit(unit, firstUnit));
  const unitLabels = [...new Set(units.map(getUnitLabel))].join(', ');

  const priced = await Promise.all(
    groups.map(
      async ({
        proposalTemplate,
        group,
        unit,
      }): Promise<Array<[string, number | null | CommonError]>> => {
        if (!unit) {
          return group.map((proposal) => [
            proposal.id,
            new ValidationError(
              `Selection is misconfigured: "${voterCostField}" is not a priced field on the form of "${parseProposalData(proposal.proposalData).title ?? proposal.id}".`,
            ),
          ]);
        }

        if (mixedUnits) {
          return group.map((proposal) => [
            proposal.id,
            new ValidationError(
              `Selection is misconfigured: the proposals price "${voterCostField}" in different units (${unitLabels}), so one budget cannot count them together.`,
            ),
          ]);
        }

        const results = await priceProposals({
          proposals: group,
          proposalTemplate,
          voterCostField,
          unit,
          otherUnit: 'throw',
        });

        return [...results].map(([id, result]) => [
          id,
          toSelectionError(result),
        ]);
      },
    ),
  );

  return new Map(priced.flat());
}

function toSelectionError(
  result: ProposalCostResult,
): number | null | CommonError {
  if (result instanceof UnpriceableCostError) {
    return new ValidationError(
      `The selection cannot price the ${result.field} of "${result.proposalTitle}". Correct the proposal, then advance the phase again.`,
    );
  }
  if (result instanceof ProposalCostUnavailableError) {
    return new CommonError(
      `The selection could not read the document of "${result.proposalTitle}" to price it. Advance the phase again; if this keeps failing, check that proposal's document.`,
    );
  }
  return result;
}
