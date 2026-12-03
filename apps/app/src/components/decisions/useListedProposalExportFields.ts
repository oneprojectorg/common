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
  phaseId?: string;
}): ListedProposalExportField[] {
  const [{ proposalTemplate }] =
    trpc.decision.getPhaseProposalTemplate.useSuspenseQuery({
      processInstanceId,
      phaseId,
    });

  return getListedProposalExportFields(proposalTemplate);
}
