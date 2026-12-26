import { Channels, listStewardshipAsks } from '@op/common';
import { listStewardshipAsksInputSchema } from '@op/common/client';

import { stewardshipAsksEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listStewardshipAsksRouter = router({
  listStewardshipAsks: networkAuthenticatedProcedure()
    .input(listStewardshipAsksInputSchema)
    .output(stewardshipAsksEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listStewardshipAsks({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.projects()]);

      return stewardshipAsksEncoder.parse(result);
    }),
});
