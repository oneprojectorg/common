import { Channels, getEffectiveProposalForm } from '@op/common';
import { getEffectiveProposalFormInputSchema } from '@op/common/client';

import { effectiveProposalFormEncoder } from '../../../encoders/decision';
import { openProcedure, router } from '../../../trpcFactory';

export const getEffectiveProposalFormRouter = router({
  getEffectiveProposalForm: openProcedure()
    .input(getEffectiveProposalFormInputSchema)
    .output(effectiveProposalFormEncoder)
    .query(async ({ ctx, input }) => {
      const formSchema = await getEffectiveProposalForm({
        ...input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return { formSchema };
    }),
});
