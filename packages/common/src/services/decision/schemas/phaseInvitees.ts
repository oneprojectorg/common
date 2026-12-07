import { z } from 'zod';

import { profileMinimalSchema } from '../../profile/schemas/profileMinimal';

/** `joined` once the person is a member of the decision; `invited` until then. */
export const phaseInviteeSchema = z.object({
  profileUserId: z.uuid(),
  email: z.string(),
  name: z.string().nullable(),
  profile: profileMinimalSchema.nullable(),
  status: z.enum(['invited', 'joined']),
  /** When the status was reached. */
  at: z.string(),
});

export type PhaseInvitee = z.infer<typeof phaseInviteeSchema>;

/** `phaseId` is the phase row id, as `decision.updatePhase` takes it. */
export const phaseInviteesInputSchema = z.object({ phaseId: z.uuid() });

export const addPhaseInviteeInputSchema = phaseInviteesInputSchema.extend({
  email: z.email('Must be a valid email address'),
});

export const phaseInviteeRefInputSchema = phaseInviteesInputSchema.extend({
  profileUserId: z.uuid(),
});

export const copyPhaseInviteesInputSchema = phaseInviteesInputSchema.extend({
  sourcePhaseId: z.uuid(),
});
