import { Channels, getInstancePhaseProposalTemplate } from '@op/common';
import { phaseIdSchema } from '@op/common/client';
import { z } from 'zod';

import { phaseProposalTemplateEncoder } from '../../../encoders/decision';
import { openProcedure, router } from '../../../trpcFactory';

export const getPhaseProposalTemplateRouter = router({
  getPhaseProposalTemplate: openProcedure()
    .input(
      z.object({
        processInstanceId: z.uuid(),
        // Absent: the instance's current phase.
        phaseId: phaseIdSchema.optional(),
      }),
    )
    .output(phaseProposalTemplateEncoder)
    .query(async ({ ctx, input }) => {
      const proposalTemplate = await getInstancePhaseProposalTemplate({
        processInstanceId: input.processInstanceId,
        phaseId: input.phaseId,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return { proposalTemplate };
    }),
});
