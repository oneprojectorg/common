import {
  affirmVoterAttestation,
  chooseVoterCategory,
  getVoterEnrolmentState,
  resolveVoterAddress,
  startVoterEnrolment,
} from '@op/common';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import {
  authenticatedConfirmedProcedure,
  openProcedure,
  router,
} from '../../trpcFactory';
import {
  trackVoterCategoryResolved,
  trackVoterEnrolled,
} from '../../utils/analytics';

const instanceInput = z.object({ processInstanceId: z.uuid() });

const voterEnrolmentRuleEncoder = z.object({
  attestation: z.string(),
  boundary: z.boolean(),
  chooseCategory: z.boolean(),
});

export const voterEnrolmentStepEncoder = z.enum([
  'awaiting_category',
  'awaiting_attestation',
  'enrolled',
]);

const voterEnrolmentEncoder = z.object({
  step: voterEnrolmentStepEncoder,
  taxonomyTermId: z.string().nullable(),
  termLabel: z.string().nullable(),
  enrolledAt: z.date().nullable(),
});

export const voterEnrolmentStateEncoder = z.object({
  rule: voterEnrolmentRuleEncoder.nullable(),
  enrolment: voterEnrolmentEncoder.nullable(),
});

export const addressResolutionEncoder = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('resolved'),
    boundary: z.object({ id: z.string(), name: z.string() }).nullable(),
  }),
  z.object({ status: z.literal('not_found') }),
  z.object({ status: z.literal('lookup_failed') }),
  z.object({ status: z.literal('outside') }),
]);

const voterEnrolmentRowEncoder = z.object({
  taxonomyTermId: z.string().nullable(),
  enrolledAt: z.date().nullable(),
});

/**
 * The web half of ADR 0008. Reads are open so a logged-out voter sees the rule
 * and the "Start voting" bar; writes need a confirmed identity, since the
 * enrolment is one ballot per person.
 */
export const voterEnrolmentRouter = router({
  getVoterEnrolment: openProcedure()
    .input(instanceInput)
    .output(voterEnrolmentStateEncoder)
    .query(({ ctx, input }) =>
      getVoterEnrolmentState({
        processInstanceId: input.processInstanceId,
        user: ctx.user,
      }),
    ),

  startVoterEnrolment: authenticatedConfirmedProcedure()
    .input(instanceInput)
    .output(voterEnrolmentRowEncoder)
    .mutation(({ ctx, input }) =>
      startVoterEnrolment({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
      }),
    ),

  // The address is never stored (ADR 0008): it is geocoded and matched to a
  // boundary, and the boundary's term is what the row keeps.
  resolveVoterAddress: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 10 },
  })
    .input(instanceInput.extend({ address: z.string().trim().min(1).max(500) }))
    .output(addressResolutionEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await resolveVoterAddress({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
        address: input.address,
      });
      waitUntil(
        trackVoterCategoryResolved({
          ctx,
          processInstanceId: input.processInstanceId,
          method: 'address',
          outcome: result.status,
        }),
      );
      return result;
    }),

  chooseVoterCategory: authenticatedConfirmedProcedure()
    .input(instanceInput.extend({ taxonomyTermId: z.uuid() }))
    .output(voterEnrolmentRowEncoder)
    .mutation(async ({ ctx, input }) => {
      const row = await chooseVoterCategory({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
        taxonomyTermId: input.taxonomyTermId,
      });
      waitUntil(
        trackVoterCategoryResolved({
          ctx,
          processInstanceId: input.processInstanceId,
          method: 'choice',
          outcome: 'resolved',
        }),
      );
      return row;
    }),

  affirmVoterAttestation: authenticatedConfirmedProcedure()
    .input(instanceInput)
    .output(voterEnrolmentRowEncoder)
    .mutation(async ({ ctx, input }) => {
      const row = await affirmVoterAttestation({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
      });
      waitUntil(
        trackVoterEnrolled({
          ctx,
          processInstanceId: input.processInstanceId,
          hasCategory: row.taxonomyTermId !== null,
        }),
      );
      return row;
    }),
});
