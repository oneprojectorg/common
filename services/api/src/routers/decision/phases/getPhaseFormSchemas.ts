import { Channels, getPhaseFormSchemas } from '@op/common';
import { getPhaseFormSchemasInputSchema } from '@op/common/client';

import { phaseFormSchemasEncoder } from '../../../encoders/decision';
import { openProcedure, router } from '../../../trpcFactory';

export const getPhaseFormSchemasRouter = router({
  getPhaseFormSchemas: openProcedure()
    .input(getPhaseFormSchemasInputSchema)
    .output(phaseFormSchemasEncoder)
    .query(async ({ ctx, input }) => {
      const formSchemas = await getPhaseFormSchemas({
        ...input,
        user: ctx.user,
      });

      ctx.registerQueryChannels([
        Channels.decisionInstance(input.processInstanceId),
      ]);

      return { formSchemas };
    }),
});
