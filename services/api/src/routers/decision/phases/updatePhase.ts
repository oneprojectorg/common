import { Channels, updatePhase } from '@op/common';
import { phaseNameInputSchema } from '@op/common/client';
import { z } from 'zod';

import {
  updatePhaseDataInputEncoder,
  updatedPhaseEncoder,
} from '../../../encoders/decision';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

export const updatePhaseRouter = router({
  updatePhase: authenticatedConfirmedProcedure()
    .input(
      z
        .object({
          phaseId: z.uuid(),
          name: phaseNameInputSchema.optional(),
          data: updatePhaseDataInputEncoder.optional(),
        })
        .refine(
          (input) => input.name !== undefined || input.data !== undefined,
          { message: 'Provide a name, data, or both' },
        ),
    )
    .output(updatedPhaseEncoder)
    .mutation(async ({ ctx, input }) => {
      const { phase, profile, formSchemas } = await updatePhase({
        user: ctx.user,
        phaseId: input.phaseId,
        name: input.name,
        data: input.data,
      });

      ctx.registerMutationChannels([
        Channels.decisionInstance(phase.processInstanceId),
      ]);

      return updatedPhaseEncoder.parse({
        id: phase.id,
        profileId: profile.id,
        name: profile.name,
        slug: profile.slug,
        data: phase.data,
        formSchemas,
      });
    }),
});
