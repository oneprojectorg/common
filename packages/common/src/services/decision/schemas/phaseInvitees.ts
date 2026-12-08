import { z } from 'zod';

import { profileMinimalSchema } from '../../profile/schemas/profileMinimal';

/** `joined` once the person is a member of the decision; `invited` until then. */
export const phaseInviteeSchema = z.object({
  email: z.string(),
  name: z.string().nullable(),
  profile: profileMinimalSchema.nullable(),
  status: z.enum(['invited', 'joined']),
  /** `participant`: takes part through what they hold on the decision, invited or not. */
  source: z.enum(['invited', 'participant']),
  /** When the status was reached. */
  at: z.string(),
});

export type PhaseInvitee = z.infer<typeof phaseInviteeSchema>;

/** `phaseId` is the phase row id, as `decision.updatePhase` takes it. */
export const phaseInviteesInputSchema = z.object({ phaseId: z.uuid() });

/** How many people one admin may add to phases in a minute: each add can send an invite email. */
export const PHASE_INVITEE_ADDS_PER_MINUTE = 30;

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
