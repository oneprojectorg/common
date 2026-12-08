import {
  phaseInviteeCountsSchema,
  phaseInviteeSchema,
} from '@op/common/client';
import type { z } from 'zod';

export const phaseInviteeEncoder = phaseInviteeSchema;

export type PhaseInvitee = z.infer<typeof phaseInviteeEncoder>;

export const phaseInviteeCountsEncoder = phaseInviteeCountsSchema;

export type PhaseInviteeCounts = z.infer<typeof phaseInviteeCountsEncoder>;
