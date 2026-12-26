import { Channels, getProject } from '@op/common';
import { getProjectInputSchema } from '@op/common/client';

import { projectWithAccessEncoder } from '../../encoders/projects';
import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

export const getProjectRouter = router({
  get: networkAuthenticatedProcedure()
    .input(getProjectInputSchema)
    .output(projectWithAccessEncoder)
    .query(async ({ ctx, input }) => {
      const project = await getProject({ slug: input.slug, user: ctx.user });

      // Role and membership changes broadcast profileMembers, so `access`
      // refreshes with them.
      ctx.registerQueryChannels([
        Channels.project(project.id),
        Channels.profileMembers(project.profileId),
        // A new update changes `updateCount`.
        Channels.profilePosts(project.profileId),
        // A change to the process's project phases broadcasts here.
        ...(project.processInstanceId
          ? [Channels.decisionInstance(project.processInstanceId)]
          : []),
      ]);

      return projectWithAccessEncoder.parse(project);
    }),
});
