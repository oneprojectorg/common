import { formatUnitAmount } from './fieldUnit';
import {
  type ProposalCost,
  getAmountsInUnit,
  getProposalCostsByForm,
} from './getProposalCostsByForm';
import type { InstanceWithPhases } from './instancePhases';
import { resolveVoterBudgetUnit } from './resolveVoterBudgetUnit';
import type { PhaseInstanceData } from './schemas/instanceData';
import { getInstanceCurrentPhase } from './utils/instance';
import {
  getBallotPhase,
  getVoterBudget,
  getVoterCostField,
} from './utils/phaseSettings';

export type BallotInstance = InstanceWithPhases<{
  id: string;
  instanceData: unknown;
  currentStateId: string | null;
  processId: string | null;
}>;

export async function priceBallotProposals({
  instance,
  proposals,
}: {
  instance: BallotInstance;
  proposals: ReadonlyArray<{
    id: string;
    proposalData: unknown;
    formSchemaId: string | null;
  }>;
}): Promise<ReadonlyMap<string, string | null>> {
  const unpriced = new Map(proposals.map(({ id }) => [id, null]));
  const phase = getBallotPhase(instance) ?? getInstanceCurrentPhase(instance);

  if (!phase) {
    return unpriced;
  }

  const voterCostField = getVoterCostField(phase);
  const hasVoterBudget = getVoterBudget(phase) !== undefined;
  const [costs, budgetUnit] = await Promise.all([
    getProposalCostsByForm({
      instanceData: instance.instanceData,
      processId: instance.processId,
      proposals,
      voterCostField,
      unreadable: 'null',
    }),
    hasVoterBudget
      ? resolveVoterBudgetUnit({
          instance,
          phaseId: phase.phaseId,
          voterCostField,
        })
      : undefined,
  ]);

  if (!hasVoterBudget) {
    return new Map(
      proposals.map(({ id }) => [id, formatProposalCost(costs.get(id))]),
    );
  }

  if (!budgetUnit) {
    return unpriced;
  }

  const amounts = getAmountsInUnit({
    proposals,
    costs,
    unit: budgetUnit,
    voterCostField,
    unreadable: 'null',
  });

  return new Map(
    proposals.map(({ id }) => [
      id,
      formatProposalCost({ amount: amounts.get(id) ?? null, unit: budgetUnit }),
    ]),
  );
}

/** An amount in the unit the ballot prices its proposals in; null when it prices none. */
export async function formatBallotAmount({
  instance,
  phase,
  amount,
}: {
  instance: BallotInstance;
  phase: PhaseInstanceData;
  amount: number;
}): Promise<string | null> {
  const unit = await resolveVoterBudgetUnit({
    instance,
    phaseId: phase.phaseId,
    voterCostField: getVoterCostField(phase),
  });

  return unit ? formatUnitAmount({ amount, unit }) : null;
}

function formatProposalCost(cost: ProposalCost | undefined): string | null {
  return cost?.amount == null || !cost.unit
    ? null
    : formatUnitAmount({ amount: cost.amount, unit: cost.unit });
}
