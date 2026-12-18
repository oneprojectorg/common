import { z } from 'zod';

import { paginationInput, total } from '../../../utils/pagination';
import { profileMinimalSchema } from '../../profile/schemas/profileMinimal';
import { MAX_PHASES_PER_DECISION } from '../utils/phaseOrder';

/**
 * `added`: on the invite list, with no invite to the decision yet. `invited`:
 * the invite is pending. `joined`: a member of the decision.
 */
export const phaseInviteeSchema = z.object({
  email: z.string(),
  name: z.string().nullable(),
  profile: profileMinimalSchema.nullable(),
  status: z.enum(['added', 'invited', 'joined']),
  /** `participant`: takes part through what they hold on the decision, invited or not. */
  source: z.enum(['invited', 'participant']),
  /** When the status was reached. */
  at: z.string(),
  /** Set for a participant who is anonymous in the process; their identity is left out. */
  participantNumber: z.number().int().nullish(),
});

export type PhaseInvitee = z.infer<typeof phaseInviteeSchema>;

/** `phaseId` is the phase row id, as `decision.updatePhase` takes it. */
export const phaseInviteesInputSchema = z.object({ phaseId: z.uuid() });

/** One page of the people of a phase. Omit `status` to list everyone. */
export const listPhaseInviteesInputSchema = phaseInviteesInputSchema
  .extend({ status: phaseInviteeSchema.shape.status.optional() })
  .extend(paginationInput('lg').shape);

/** Phases of one decision, each named once. */
export const phaseInviteeCountsInputSchema = z.object({
  phaseIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_PHASES_PER_DECISION)
    .refine((ids) => new Set(ids).size === ids.length, 'Name a phase once'),
});

export const phaseInviteeCountsSchema = z.object({
  phaseId: z.uuid(),
  /** Everyone `listPhaseInvitees` lists with no status. */
  total,
  added: total,
  invited: total,
  joined: total,
  /** Everyone on the invite list, also those listed as participants. */
  inviteeCount: total,
});

export type PhaseInviteeCounts = z.infer<typeof phaseInviteeCountsSchema>;

/** How many people `sendPhaseInvites` invited to the decision. */
export const sentPhaseInvitesSchema = z.object({ invitedCount: total });

/** How many people one admin may add to phases in a minute. */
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
