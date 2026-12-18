import { Channels, createPhase } from '@op/common';
import {
  phaseNameInputSchema,
  proposalTitleLabelInputSchema,
} from '@op/common/client';
import { z } from 'zod';

import { createPhaseDataInputEncoder } from '../../../encoders/decision';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';

const createPhaseOutputSchema = z.object({
  id: z.string(),
  profileId: z.string(),
  processInstanceId: z.string(),
  sortOrder: z.number(),
  name: z.string(),
  slug: z.string(),
});

export const createPhaseRouter = router({
  createPhase: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 30 },
  })
    .input(
      z.object({
        instanceId: z.uuid(),
        name: phaseNameInputSchema,
        sortOrder: z.number().int().min(0).max(2_147_483_647),
        data: createPhaseDataInputEncoder.optional(),
        proposalTitleLabel: proposalTitleLabelInputSchema.optional(),
      }),
    )
    .output(createPhaseOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { phase, profile } = await createPhase({
        user: ctx.user,
        processInstanceId: input.instanceId,
        name: input.name,
        sortOrder: input.sortOrder,
        data: input.data,
        proposalTitleLabel: input.proposalTitleLabel,
      });

      ctx.registerMutationChannels([
        Channels.decisionInstance(phase.processInstanceId),
      ]);

      return createPhaseOutputSchema.parse({
        id: phase.id,
        profileId: profile.id,
        processInstanceId: phase.processInstanceId,
        sortOrder: phase.sortOrder,
        name: profile.name,
        slug: profile.slug,
      });
    }),
});
