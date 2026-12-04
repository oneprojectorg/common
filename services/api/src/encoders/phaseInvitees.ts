import { profileMinimalSchema } from '@op/common/client';
import { z } from 'zod';

/** A person invited to a phase, as the process admin lists them. */
export const phaseInviteeEncoder = z.object({
  profileUserId: z.uuid(),
  email: z.string(),
  name: z.string().nullable(),
  // The person's individual profile, for the avatar.
  profile: profileMinimalSchema.nullable(),
  // `joined` once the person is a member of the decision.
  status: z.enum(['invited', 'joined']),
  // When the status was reached.
  at: z.string(),
});

export type PhaseInvitee = z.infer<typeof phaseInviteeEncoder>;
