import {
  Channels,
  getNotificationChannels,
  submitProposalRevision,
} from '@op/common';
import { proposalReviewRequestListSchema } from '@op/common/client';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const submitProposalRevisionRouter = router({
  submitProposalRevision: networkAuthenticatedProcedure()
    .input(
      z.object({
        proposalId: z.uuid(),
        note: z.string().trim().min(1),
      }),
    )
    .output(proposalReviewRequestListSchema)
    .mutation(async ({ ctx, input }) => {
      const result = await submitProposalRevision({
        proposalId: input.proposalId,
        note: input.note,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        ...result.proposalAssignmentIds.map((assignmentId) =>
          Channels.reviewAssignment(assignmentId),
        ),
        Channels.reviewAssignments(result.processInstanceId),
        Channels.decisionProposal(result.processInstanceId, input.proposalId),
        ...getNotificationChannels({ authUserIds: result.resolvedAuthUserIds }),
      ]);

      return proposalReviewRequestListSchema.parse({ items: result.items });
    }),
});
