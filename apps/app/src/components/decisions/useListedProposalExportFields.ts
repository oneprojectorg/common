'use client';

import { trpc } from '@op/api/client';

import {
  type ListedProposalExportField,
  getListedProposalExportFields,
} from './proposalExportFields';

/** Suspends until the phase's proposal template loads. */
export function useListedProposalExportFields({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}): ListedProposalExportField[] {
  const [{ formSchemas }] = trpc.decision.getPhaseFormSchemas.useSuspenseQuery({
    processInstanceId,
    phaseId,
    type: 'proposal',
  });

  return getListedProposalExportFields(formSchemas[0]?.schema ?? null);
}
