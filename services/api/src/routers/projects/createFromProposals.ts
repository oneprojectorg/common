import { Channels, createProjectsFromProposals } from '@op/common';
import { createProjectsFromProposalsInputSchema } from '@op/common/client';
import { waitUntil } from '@vercel/functions';

import { createdProjectsEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';
import { trackProjectCreated } from '../../utils/analytics';

export const createProjectFromProposalsRouter = router({
  createFromProposals: networkAuthenticatedProcedure()
    .input(createProjectsFromProposalsInputSchema)
    .output(createdProjectsEncoder)
    .mutation(async ({ ctx, input }) => {
      const projects = await createProjectsFromProposals({
        data: input,
        user: ctx.user,
      });

      ctx.registerMutationChannels([
        Channels.projects(),
        Channels.decisionProposals(input.processInstanceId),
      ]);

      waitUntil(
        Promise.all(
          projects.map((project, index) =>
            trackProjectCreated({
              ctx,
              project,
              proposalCount: new Set(input.projects[index]?.proposalIds).size,
            }),
          ),
        ),
      );

      return createdProjectsEncoder.parse({ items: projects });
    }),
});
