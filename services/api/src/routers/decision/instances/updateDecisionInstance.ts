import { trackPhaseEndDateChanged } from '@op/analytics';
import {
  Channels,
  invalidateDecisionInstance,
  updateDecisionInstance,
  resolveProfilePhases,
} from '@op/common';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import {
  decisionProfileWithSchemaEncoder,
  updateDecisionInstanceInputSchema,
} from '../../../encoders/decision';
import { authenticatedConfirmedProcedure, router } from '../../../trpcFactory';
import { trackAnonymousParticipationChanged } from '../../../utils/analytics';

const updateDecisionInstanceOutputSchema =
  decisionProfileWithSchemaEncoder.extend({ didPublish: z.boolean() });

export const updateDecisionInstanceRouter = router({
  updateDecisionInstance: authenticatedConfirmedProcedure()
    .input(updateDecisionInstanceInputSchema)
    .output(updateDecisionInstanceOutputSchema)
    .mutation(async ({ ctx, input }) => {
      const { user } = ctx;

      const {
        profile,
        phaseRows,
        phaseEndDateChanges,
        didPublish,
        anonymousParticipationChange,
      } = await updateDecisionInstance({
        ...input,
        user,
      });

      // Await — the client refetches `getInstance` immediately after this
      // mutation lands (via the `Channels.decisionInstance` subscription), so
      // the cache must be cleared before we respond or the refetch races back
      // a stale snapshot.
      await invalidateDecisionInstance(input.instanceId);

      ctx.registerMutationChannels([
        Channels.decisionInstance(input.instanceId),
      ]);

      for (const change of phaseEndDateChanges) {
        waitUntil(
          trackPhaseEndDateChanged(ctx.user.id, input.instanceId, {
            phase_id: change.phaseId,
            previous_end_date: change.previousEndDate,
            new_end_date: change.newEndDate,
          }),
        );
      }

      if (anonymousParticipationChange !== null) {
        waitUntil(
          trackAnonymousParticipationChanged({
            ctx,
            processInstanceId: input.instanceId,
            allowed: anonymousParticipationChange,
          }),
        );
      }

      return updateDecisionInstanceOutputSchema.parse({
        ...(await resolveProfilePhases({ profile, phases: phaseRows })),
        didPublish,
      });
    }),
});
