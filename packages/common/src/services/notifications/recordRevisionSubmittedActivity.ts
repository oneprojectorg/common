import { db } from '@op/db/client';
import {
  ProposalReviewAssignmentStatus,
  profiles,
  proposalReviewAssignments,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { defineVerb } from './verbs/types';
import type { RevisionSubmittedSnapshot } from './views';

export interface RevisionSubmittedPayload {
  assignmentId: string;
  proposalId: string;
  sourceProfileId: string;
}

const revisionSubmittedContextSchema = z.object({
  status: z.string(),
  reviewer: profileRefSchema,
  authorName: z.string(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
});

type RevisionSubmittedContext = z.infer<typeof revisionSubmittedContextSchema>;

const getReviewClosedReason = (status: string) =>
  status === ProposalReviewAssignmentStatus.COMPLETED
    ? 'Review is already complete; no notification'
    : null;

const getRevisionSubmittedContext = async ({
  assignmentId,
  proposalId,
  sourceProfileId,
}: RevisionSubmittedPayload): Promise<RevisionSubmittedContext | null> => {
  const [assignment, author] = await Promise.all([
    db.query.proposalReviewAssignments.findFirst({
      where: { id: assignmentId, proposalId },
      with: {
        reviewer: true,
        proposal: { with: { profile: true } },
        processInstance: { with: { profile: true } },
      },
    }),
    db
      .select({ name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, sourceProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!assignment || !author) {
    return null;
  }

  const { reviewer, proposal, processInstance } = assignment;

  return {
    status: assignment.status,
    reviewer: { id: reviewer.id, type: reviewer.type },
    authorName: author.name,
    proposalTitle: proposal.profile.name,
    processName: processInstance.name,
    decisionSlug: processInstance.profile?.slug ?? null,
  };
};

export const reviewRevisionSubmittedVerb = defineVerb({
  verb: Events.reviewProposalRevisionSubmitted.name,
  load: getRevisionSubmittedContext,
  contextSchema: revisionSubmittedContextSchema,
  buildActivity: (context, { assignmentId, proposalId, sourceProfileId }) => ({
    actorId: sourceProfileId,
    objectType: 'proposalReviewAssignment',
    objectId: assignmentId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      authorName: context.authorName,
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      assignmentId,
    } satisfies RevisionSubmittedSnapshot,
  }),
  skip: ({ status }) => getReviewClosedReason(status),
  getClosedReason: async ({ payload, db: tx }) => {
    const [assignment] = await tx
      .select({ status: proposalReviewAssignments.status })
      .from(proposalReviewAssignments)
      .where(eq(proposalReviewAssignments.id, payload.assignmentId))
      .for('update');
    return assignment
      ? getReviewClosedReason(assignment.status)
      : 'Review assignment is gone; no notification';
  },
  resolveRecipients: async ({ reviewer }) => {
    const recipients = await listProfileRecipients(reviewer);
    return recipients.map(({ authUserId }) => ({
      authUserId,
      category: 'proposalsAndComments' as const,
      actionRequired: true,
    }));
  },
  messages: {
    gone: 'Review assignment is gone; nothing recorded',
    suppressed: 'Review assignment is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
