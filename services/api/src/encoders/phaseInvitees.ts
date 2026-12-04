import { phaseInviteeSchema } from '@op/common/client';
import type { z } from 'zod';

/** A person invited to a phase, as the process admin lists them. */
export const phaseInviteeEncoder = phaseInviteeSchema;

export type PhaseInvitee = z.infer<typeof phaseInviteeEncoder>;
