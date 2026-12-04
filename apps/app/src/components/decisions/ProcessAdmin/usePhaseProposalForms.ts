import { trpc } from '@op/api/client';
import type { DecisionPhase } from '@op/api/encoders';
import {
  type ProposalTemplateSchema,
  isDevelopPhase,
  isSubmitPhase,
} from '@op/common/client';

/**
 * The form each phase that collects proposals is written under, its form row
 * included; a phase that collects none is absent from the map.
 */
export function usePhaseProposalForms({
  processInstanceId,
  phases,
}: {
  processInstanceId: string;
  phases: ReadonlyArray<Pick<DecisionPhase, 'phaseId' | 'rules'>>;
}): ReadonlyMap<string, ProposalTemplateSchema | null> {
  const collecting = phases.filter(
    (phase) => isSubmitPhase(phase) || isDevelopPhase(phase),
  );
  const [results] = trpc.useSuspenseQueries((t) =>
    collecting.map(({ phaseId }) =>
      t.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId,
        type: 'proposal',
      }),
    ),
  );

  return new Map(
    collecting.map(({ phaseId }, index) => [
      phaseId,
      results[index]?.formSchemas[0]?.schema ?? null,
    ]),
  );
}
