'use client';

import { trpc } from '@op/api/client';

import {
  type ListedProposalExportField,
  getListedProposalExportFields,
} from './proposalExportFields';

/** Suspends until the proposal form of the phase's proposals loads. */
export function useListedProposalExportFields({
  processInstanceId,
  phaseId,
}: {
  processInstanceId: string;
  phaseId: string;
}): ListedProposalExportField[] {
  const [{ formSchema }] =
    trpc.decision.getEffectiveProposalForm.useSuspenseQuery({
      processInstanceId,
      phaseId,
    });

  return getListedProposalExportFields(formSchema?.schema ?? null);
}
