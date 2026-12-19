import { Channels, createProjectFromProposals } from '@op/common';
import { createProjectFromProposalsInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { projectEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectCreated } from '../../utils/analytics';

export const createProjectFromProposalsRouter = router({
  createFromProposals: networkAuthenticatedProcedure()
    .input(createProjectFromProposalsInputSchema)
    .output(projectEncoder)
    .mutation(async ({ ctx, input }) => {
      const project = await createProjectFromProposals({
        data: input,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.projects(),
        Channels.decisionProposals(input.processInstanceId),
      ]);

      waitUntil(
        trackProjectCreated({
          ctx,
          project,
          proposalCount: new Set(input.proposalIds).size,
        }),
      );

      return projectEncoder.parse(project);
    }),
});
