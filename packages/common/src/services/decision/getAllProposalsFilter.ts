import { type SQL, and, eq, isNull, notInArray } from '@op/db/client';
import { ProposalStatus, proposals } from '@op/db/schema';

import { notSuperseded } from './proposalSupersession';
import { excludeRejectedUnlessAsked } from './proposalVisibility';

/**
 * The proposals of the "All proposals" tab before the optional filters and
 * the non-admin visibility rules: drafts, duplicates, superseded, soft-deleted
 * and moderation-detached proposals are left out, and rejected ones unless
 * `status` asks for them. The process-wide export reads the same set.
 */
export const getAllProposalsFilter = ({
  proposalsTable,
  processInstanceId,
  status,
}: {
  proposalsTable: typeof proposals;
  processInstanceId: string;
  status?: ProposalStatus;
}): SQL =>
  and(
    eq(proposalsTable.processInstanceId, processInstanceId),
    status ? eq(proposalsTable.status, status) : undefined,
    excludeRejectedUnlessAsked({ proposalsTable, status }),
    notInArray(proposalsTable.status, [
      ProposalStatus.DRAFT,
      ProposalStatus.DUPLICATE,
    ]),
    notSuperseded({ proposalId: proposalsTable.id, processInstanceId }),
    isNull(proposalsTable.deletedAt),
    // Moderation-detached (CSAM) proposals are invisible to everyone, admins
    // included.
    isNull(proposalsTable.moderationDetachedAt),
  )!;
