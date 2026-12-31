import {
  VOTER_ENROLMENT_WEB_STEPS,
  affirmVoterAttestation,
  chooseVoterCategory,
  getVoterEnrolmentState,
  resolveVoterAddress,
  suggestVoterAddresses,
} from '@op/common';
import { list } from '@op/common/client';
import { waitUntil } from '@vercel/functions';
import { z } from 'zod';

import { voterEnrolmentRuleEncoder } from '../../encoders/decision';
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

const voterEnrolmentEncoder = z.object({
  step: z.enum(VOTER_ENROLMENT_WEB_STEPS),
  taxonomyTermId: z.string().nullable(),
  termLabel: z.string().nullable(),
  enrolledAt: z.date().nullable(),
});

const voterEnrolmentStateEncoder = z.object({
  rule: voterEnrolmentRuleEncoder.required().nullable(),
  enrolment: voterEnrolmentEncoder.nullable(),
});

const addressResolutionEncoder = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('resolved'),
    boundary: z.object({ id: z.string(), name: z.string() }).nullable(),
  }),
  z.object({ status: z.enum(['not_found', 'lookup_failed', 'outside']) }),
]);

const addressSuggestionsEncoder = list(
  z.object({ id: z.string(), name: z.string(), address: z.string() }),
);

const voterEnrolmentRowEncoder = z.object({
  taxonomyTermId: z.string().nullable(),
  enrolledAt: z.date().nullable(),
});

// Reads are open so a logged-out voter sees the rule; writes need a confirmed
// identity, one ballot per person (ADR 0008).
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

  // The address is never stored, only the matched boundary's term (ADR 0008).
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

  // A mutation, so the text travels in the body and not in a logged URL.
  suggestVoterAddresses: authenticatedConfirmedProcedure({
    rateLimit: { windowSize: 60, maxRequests: 40 },
  })
    .input(instanceInput.extend({ query: z.string().trim().min(3).max(500) }))
    .output(addressSuggestionsEncoder)
    .mutation(async ({ ctx, input }) => ({
      items: await suggestVoterAddresses({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
        query: input.query,
      }),
    })),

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
