import {
  VOTER_ADDRESS_RESOLUTION_STATUSES,
  enrolVoter,
  getGeocoder,
  resolveVoterAddress,
} from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../trpcFactory';

const VOTER_ADDRESS_MAX_LENGTH = 500;

const enrolmentConfirmationEncoder = z.object({
  status: z.literal('enrolled'),
});

const addressResolutionEncoder = z.object({
  status: z.enum(VOTER_ADDRESS_RESOLUTION_STATUSES),
  // Only a `resolved` lookup names a boundary, and only when one matched.
  boundary: z.object({ id: z.string(), name: z.string() }).nullable(),
});

export const voterEnrolmentRouter = router({
  // Affirms the current phase's attestation. The voter's resulting state is
  // read back through getVotingStatus.
  affirmVoterEnrolment: networkAuthenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 5 },
  })
    .input(z.object({ processInstanceId: z.uuid() }))
    .output(enrolmentConfirmationEncoder)
    .mutation(async ({ ctx, input }) => {
      await enrolVoter({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
      });

      return { status: 'enrolled' as const };
    }),

  resolveVoterEnrolmentAddress: networkAuthenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 5 },
  })
    .input(
      z.object({
        processInstanceId: z.uuid(),
        address: z.string().trim().min(1).max(VOTER_ADDRESS_MAX_LENGTH),
      }),
    )
    .output(addressResolutionEncoder)
    .mutation(async ({ ctx, input }) => {
      const result = await resolveVoterAddress({
        processInstanceId: input.processInstanceId,
        authUserId: ctx.user.id,
        address: input.address,
        geocode: getGeocoder(),
      });

      return {
        status: result.status,
        boundary: result.status === 'resolved' ? result.boundary : null,
      };
    }),
});
