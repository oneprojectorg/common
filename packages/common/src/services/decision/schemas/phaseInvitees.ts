import { z } from 'zod';

import { profileMinimalSchema } from '../../profile/schemas/profileMinimal';

/** `joined` once the person is a member of the decision; `invited` until then. */
export const phaseInviteeSchema = z.object({
  email: z.string(),
  name: z.string().nullable(),
  profile: profileMinimalSchema.nullable(),
  status: z.enum(['invited', 'joined']),
  /**
   * `invited`: on the invite list of the phase. `member`: not on the list, and
   * may take part through what they hold on the decision.
   */
  source: z.enum(['invited', 'member']),
  /** When the status was reached. */
  at: z.string(),
});

export type PhaseInvitee = z.infer<typeof phaseInviteeSchema>;

/** `phaseId` is the phase row id, as `decision.updatePhase` takes it. */
export const phaseInviteesInputSchema = z.object({ phaseId: z.uuid() });

export const addPhaseInviteeInputSchema = phaseInviteesInputSchema.extend({
  email: z.email('Must be a valid email address'),
});

/** An invitee is named by their email, with or without an account. */
export const phaseInviteeRefInputSchema = phaseInviteesInputSchema.extend({
  email: z.email(),
});

export const copyPhaseInviteesInputSchema = phaseInviteesInputSchema.extend({
  sourcePhaseId: z.uuid(),
});
