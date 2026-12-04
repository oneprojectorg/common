import { trpc } from '@op/api/client';
import type { DecisionPhase } from '@op/api/encoders';
import {
  type ProposalTemplateSchema,
  collectsProposals,
} from '@op/common/client';
import { useDeferredValue } from 'react';

/** The form each phase that collects proposals is written under, by phase key. */
export function usePhaseProposalForms({
  processInstanceId,
  phases,
}: {
  processInstanceId: string;
  phases: ReadonlyArray<Pick<DecisionPhase, 'phaseId' | 'rules'>>;
}): ReadonlyMap<string, ProposalTemplateSchema | undefined> {
  // Deferred, so a newly added phase loads its form behind the current rail.
  const phaseIds = useDeferredValue(
    phases
      .filter(collectsProposals)
      .map(({ phaseId }) => phaseId)
      .join('\n'),
  )
    .split('\n')
    .filter(Boolean);
  const [results] = trpc.useSuspenseQueries((t) =>
    phaseIds.map((phaseId) =>
      t.decision.getPhaseFormSchemas({
        processInstanceId,
        phaseId,
        type: 'proposal',
      }),
    ),
  );

  return new Map(
    phaseIds.map((phaseId, index) => [
      phaseId,
      results[index]?.formSchemas[0]?.schema,
    ]),
  );
}
