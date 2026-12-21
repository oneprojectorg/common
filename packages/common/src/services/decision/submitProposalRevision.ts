import { trackRevisionResponseSubmitted } from '@op/analytics';
import { db, sql } from '@op/db/client';
import {
  CollaborationDocumentVersionKind,
  ProposalReviewAssignmentStatus,
  type ProposalReviewRequest,
  ProposalReviewRequestState,
  proposalReviewAssignments,
  proposalReviewRequests,
  proposals,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { and, eq, inArray } from 'drizzle-orm';

import {
  CommonError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils';
import { assertUserByAuthId } from '../assert';
import {
  assertDecisionOpen,
  assertDecisionOpenForWrite,
} from './assertDecisionOpen';
import {
  type ProposalVersionData,
  createProposalVersion,
} from './createProposalVersion';
import { createTipTapProposalVersion } from './createTipTapProposalVersion';
import { flushProposalDocument } from './flushProposalDocument';
import { getCollaborationBackend } from './getCollaborationBackend';
import { getCurrentProposalHistoryIds } from './proposal/history';
import { parseProposalData } from './proposalDataSchema';
import { resolveProposalFormSchema } from './resolveProposalFormSchema';

export interface SubmitProposalRevisionResult {
  items: Array<ProposalReviewRequest>;
  proposalAssignmentIds: Array<string>;
  processInstanceId: string;
  proposalHistoryId: string;
}

/**
 * Resubmits a proposal once and answers every revision request open on it with
 * one author note. Requests from an earlier phase stay open.
 */
export async function submitProposalRevision({
  proposalId,
  note,
  user,
}: {
  proposalId: string;
  note: string;
  user: User;
}): Promise<SubmitProposalRevisionResult> {
  const [proposal, dbUser] = await Promise.all([
    db.query.proposals.findFirst({
      where: { id: proposalId },
      with: {
        processInstance: true,
        // Every assignment of the proposal, for the realtime fan-out: a new
        // version changes what all of its reviewers see, not only the ones
        // whose request this answers.
        reviewAssignments: { columns: { id: true } },
      },
    }),
    assertUserByAuthId(user.id),
  ]);

  if (!proposal) {
    throw new NotFoundError('Proposal', proposalId);
  }

  if (!dbUser.profileId) {
    throw new UnauthorizedError('User must have an active profile');
  }

  if (proposal.submittedByProfileId !== dbUser.profileId) {
    throw new UnauthorizedError(
      "You don't have access to resubmit this proposal",
    );
  }

  assertDecisionOpen({ status: proposal.processInstance.status });

  const trimmedNote = note.trim();

  if (trimmedNote.length === 0) {
    throw new ValidationError('A note for reviewers is required');
  }

  const currentPhaseId = proposal.processInstance.currentStateId;

  if (currentPhaseId == null) {
    throw new ValidationError(
      'This proposal has no open revision requests to answer',
    );
  }

  const openRequests = await db.query.proposalReviewRequests.findMany({
    columns: { id: true, assignmentId: true },
    where: {
      state: ProposalReviewRequestState.REQUESTED,
      assignment: {
        proposalId: proposal.id,
        phaseId: currentPhaseId,
      },
    },
  });

  if (openRequests.length === 0) {
    throw new ValidationError(
      'This proposal has no open revision requests to answer',
    );
  }

  const requestIds = openRequests.map((request) => request.id);
  const assignmentIds = [
    ...new Set(openRequests.map((request) => request.assignmentId)),
  ];

  const proposalData = parseProposalData(proposal.proposalData);

  const collaborationDocId = proposalData.collaborationDocId;
  if (!collaborationDocId) {
    throw new ValidationError('Proposal is missing a collaboration document');
  }

  const [formSchema, backend] = await Promise.all([
    resolveProposalFormSchema(
      proposal.processInstance.instanceData,
      proposal.processInstance.processId,
      proposal.formSchemaId,
    ),
    getCollaborationBackend(collaborationDocId),
  ]);

  let tipTapVersionData: ProposalVersionData | null = null;
  if (backend === 'hocuspocus') {
    await flushProposalDocument(collaborationDocId);
  } else {
    tipTapVersionData = await createTipTapProposalVersion({
      collaborationDocId,
      input: {
        name: 'Resubmitted',
        meta: {
          eventType: 'proposal_revision_submitted',
          proposalId,
        },
      },
      formSchema,
    });

    if (tipTapVersionData == null) {
      throw new CommonError(
        'We could not submit your revision right now. Please try again.',
      );
    }
  }

  const now = new Date().toISOString();

  const { items, proposalHistoryId } = await db.transaction(async (tx) => {
    await assertDecisionOpenForWrite({
      tx,
      instanceId: proposal.processInstanceId,
    });

    const versionData =
      tipTapVersionData ??
      (await createProposalVersion({
        tx,
        collaborationDocId,
        kind: CollaborationDocumentVersionKind.RESUBMITTED,
        createdByProfileId: dbUser.profileId,
        formSchema,
      }));

    // A new pointer changes proposal_data, so the history trigger snapshots
    // the resubmitted proposal.
    const [updatedProposal] = await tx
      .update(proposals)
      .set({
        updatedAt: now,
        ...(versionData && {
          proposalData: sql`${proposals.proposalData} || ${JSON.stringify(versionData)}::jsonb`,
        }),
      })
      .where(eq(proposals.id, proposal.id))
      .returning();

    if (!updatedProposal) {
      throw new CommonError('Failed to update proposal for the revision');
    }

    const historyId = (
      await getCurrentProposalHistoryIds({
        proposalIds: [proposal.id],
        db: tx,
      })
    ).get(proposal.id);

    if (!historyId) {
      throw new CommonError('Failed to find proposal history snapshot');
    }

    const updatedRequests = await tx
      .update(proposalReviewRequests)
      .set({
        state: ProposalReviewRequestState.RESUBMITTED,
        respondedAt: now,
        responseComment: trimmedNote,
        respondedProposalHistoryId: historyId,
      })
      .where(
        and(
          inArray(proposalReviewRequests.id, requestIds),
          eq(
            proposalReviewRequests.state,
            ProposalReviewRequestState.REQUESTED,
          ),
        ),
      )
      .returning();

    if (updatedRequests.length === 0) {
      throw new ValidationError(
        'This proposal has no open revision requests to answer',
      );
    }

    await tx
      .update(proposalReviewAssignments)
      .set({
        assignedProposalHistoryId: historyId,
        status: ProposalReviewAssignmentStatus.READY_FOR_RE_REVIEW,
      })
      .where(
        and(
          inArray(proposalReviewAssignments.id, assignmentIds),
          eq(
            proposalReviewAssignments.status,
            ProposalReviewAssignmentStatus.AWAITING_AUTHOR_REVISION,
          ),
        ),
      );

    return { items: updatedRequests, proposalHistoryId: historyId };
  });

  waitUntil(
    trackRevisionResponseSubmitted(
      user.id,
      proposal.processInstanceId,
      proposal.id,
      {
        request_count: items.length,
      },
    ),
  );

  return {
    items,
    proposalAssignmentIds: proposal.reviewAssignments.map(
      (assignment) => assignment.id,
    ),
    processInstanceId: proposal.processInstanceId,
    proposalHistoryId,
  };
}
