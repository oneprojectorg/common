import { collectsProposals } from '@op/common/client';

type PhaseWithRules = Parameters<typeof collectsProposals>[0];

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
  processInstanceId: string;
  phaseId: string;
  processName: string;
  phaseName: string;
}

/** Phases that take submissions, in other processes the user manages. */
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
        processInstanceId: id,
        phaseId: phase.phaseId,
        processName: decision.name,
        phaseName: phase.name ?? phase.phaseId,
      }));
  });
}
