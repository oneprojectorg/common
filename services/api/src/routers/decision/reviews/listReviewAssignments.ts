import {
  Channels,
  REVIEW_ASSIGNMENT_SORTS,
  listReviewAssignments,
  reviewAssignmentListSchema,
  reviewAssignmentQueueScopeSchema,
} from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';
import { paginationSchema } from '../../../utils';

export const listReviewAssignmentsRouter = router({
  listReviewAssignments: networkAuthenticatedProcedure()
    .input(
      reviewAssignmentQueueScopeSchema
        .extend({ sort: z.enum(REVIEW_ASSIGNMENT_SORTS).optional() })
        .merge(paginationSchema),
    )
    .output(reviewAssignmentListSchema)
    .query(async ({ ctx, input }) => {
      ctx.registerQueryChannels([
        Channels.reviewAssignments(input.processInstanceId),
      ]);

      return await listReviewAssignments({
        processInstanceId: input.processInstanceId,
        phaseId: input.phaseId,
        status: input.status,
        categoryIds: input.categoryIds,
        proposalProfileId: input.proposalProfileId,
        answerFilter: input.answerFilter,
        sort: input.sort,
        cursor: input.cursor,
        limit: input.limit,
        user: ctx.user,
      });
    }),
});
