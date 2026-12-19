import { Channels, listProjectHistory } from '@op/common';
import { listProjectHistoryInputSchema } from '@op/common/client';

import { projectHistoryEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const listProjectHistoryRouter = router({
  listHistory: networkAuthenticatedProcedure()
    .input(listProjectHistoryInputSchema)
    .output(projectHistoryEncoder)
    .query(async ({ ctx, input }) => {
      const result = await listProjectHistory({ ...input, user: ctx.user });

      ctx.registerQueryChannels([Channels.project(input.projectId)]);

      return projectHistoryEncoder.parse(result);
    }),
});
