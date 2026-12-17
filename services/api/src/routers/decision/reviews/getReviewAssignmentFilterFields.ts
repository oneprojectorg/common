import {
  Channels,
  formSchemaFilterFieldsSchema,
  getReviewAssignmentFilterFields,
  reviewAssignmentQueueScopeSchema,
} from '@op/common';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getReviewAssignmentFilterFieldsRouter = router({
  getReviewAssignmentFilterFields: networkAuthenticatedProcedure()
    .input(reviewAssignmentQueueScopeSchema)
    .output(formSchemaFilterFieldsSchema)
    .query(async ({ ctx, input }) => {
      ctx.registerQueryChannels([
        Channels.reviewAssignments(input.processInstanceId),
      ]);

      return await getReviewAssignmentFilterFields({
        processInstanceId: input.processInstanceId,
        phaseId: input.phaseId,
        status: input.status,
        categoryIds: input.categoryIds,
        proposalProfileId: input.proposalProfileId,
        answerFilter: input.answerFilter,
        user: ctx.user,
      });
    }),
});
