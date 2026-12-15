import { db } from '@op/db/client';
import {
  ProposalReviewRequestState,
  proposalReviewRequests,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { listProfileRecipients } from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { defineVerb } from './verbs/types';
import type { RevisionRequestSnapshot } from './views';

const EXCERPT_LENGTH = 280;

type RevisionRequestPayload = z.infer<
  typeof Events.reviewRevisionRequested.schema
>;

const revisionRequestContextSchema = z.object({
  state: z.string(),
  requestComment: z.string(),
  proposalId: z.string(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  submittedBy: profileRefSchema.nullable(),
});

type RevisionRequestContext = z.infer<typeof revisionRequestContextSchema>;

const getRequestClosedReason = (state: string | null) =>
  state === ProposalReviewRequestState.REQUESTED
    ? null
    : 'Revision request is no longer open; no notification';

const getRevisionRequestContext = async ({
  assignmentId,
  revisionRequestId,
}: RevisionRequestPayload): Promise<RevisionRequestContext | null> => {
  const request = await db.query.proposalReviewRequests.findFirst({
    where: { id: revisionRequestId, assignmentId },
    with: {
      assignment: {
        with: {
          proposal: { with: { profile: true, submittedBy: true } },
          processInstance: { with: { profile: true } },
        },
      },
    },
  });

  if (!request) {
    return null;
  }

  const { proposal, processInstance } = request.assignment;

  return {
    state: request.state,
    requestComment: request.requestComment,
    proposalId: proposal.id,
    proposalTitle: proposal.profile.name,
    processName: processInstance.name,
    decisionSlug: processInstance.profile?.slug ?? null,
    proposalProfileId: proposal.profileId,
    submittedBy: proposal.submittedBy
      ? { id: proposal.submittedBy.id, type: proposal.submittedBy.type }
      : null,
  };
};

export const reviewRevisionRequestedVerb = defineVerb({
  verb: Events.reviewRevisionRequested.name,
  load: getRevisionRequestContext,
  contextSchema: revisionRequestContextSchema,
  buildActivity: (context, { revisionRequestId }) => ({
    actorId: null,
    objectType: 'proposalReviewRequest',
    objectId: revisionRequestId,
    targetType: 'proposal',
    targetId: context.proposalId,
    snapshot: {
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      requestExcerpt: context.requestComment.slice(0, EXCERPT_LENGTH),
    } satisfies RevisionRequestSnapshot,
  }),
  // The relay can run after the author already answered the request.
  skip: ({ state }) => getRequestClosedReason(state),
  getClosedReason: async ({ payload, db: tx }) => {
    const [request] = await tx
      .select({ state: proposalReviewRequests.state })
      .from(proposalReviewRequests)
      .where(eq(proposalReviewRequests.id, payload.revisionRequestId))
      .for('update');
    return getRequestClosedReason(request?.state ?? null);
  },
  resolveRecipients: async ({ submittedBy }) => {
    if (!submittedBy) {
      return [];
    }
    const recipients = await listProfileRecipients(submittedBy);
    return recipients.map(({ authUserId }) => ({
      authUserId,
      category: 'proposalsAndComments' as const,
      actionRequired: true,
    }));
  },
  messages: {
    gone: 'Revision request is gone; nothing recorded',
    suppressed: 'Revision request is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
