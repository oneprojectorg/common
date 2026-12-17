import { collectsProposals } from '@op/common/client';

type PhaseWithRules = Parameters<typeof collectsProposals>[0];

/** The parts of a listed decision that say which of its phases take submissions. */
export interface ProposalFormSourceDecision {
  name: string;
  processInstance: {
    id: string;
    access?: { admin: boolean };
    instanceData: {
      phases?: (PhaseWithRules & { phaseId: string; name?: string })[];
    };
  };
}

export interface ProposalFormSource {
  key: string;
  processInstanceId: string;
  phaseId: string;
  processName: string;
  phaseName: string;
}

/**
 * Every phase of another process whose submission form an admin could copy
 * questions from. Processes the user doesn't manage are left out.
 */
export function getProposalFormSources({
  decisions,
  currentProcessInstanceId,
}: {
  decisions: ProposalFormSourceDecision[];
  currentProcessInstanceId: string;
}): ProposalFormSource[] {
  return decisions.flatMap((decision) => {
    const { id, access, instanceData } = decision.processInstance;
    if (!access?.admin || id === currentProcessInstanceId) {
      return [];
    }
    return (instanceData.phases ?? [])
      .filter(collectsProposals)
      .map((phase): ProposalFormSource => ({
        key: `${id}:${phase.phaseId}`,
        processInstanceId: id,
        phaseId: phase.phaseId,
        processName: decision.name,
        phaseName: phase.name ?? phase.phaseId,
      }));
  });
}
