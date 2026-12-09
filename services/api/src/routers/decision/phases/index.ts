import { mergeRouters } from '../../../trpcFactory';
import { addPhaseInviteeRouter } from './addPhaseInvitee';
import { copyPhaseInviteesRouter } from './copyPhaseInvitees';
import { createPhaseRouter } from './createPhase';
import { deletePhaseRouter } from './deletePhase';
import { getEffectiveProposalFormRouter } from './getEffectiveProposalForm';
import { getPhaseFormSchemasRouter } from './getPhaseFormSchemas';
import { listPhaseInviteesRouter } from './listPhaseInvitees';
import { removePhaseInviteeRouter } from './removePhaseInvitee';
import { reorderPhasesRouter } from './reorderPhases';
import { resendPhaseInviteRouter } from './resendPhaseInvite';
import { updatePhaseRouter } from './updatePhase';

export const phasesRouter = mergeRouters(
  createPhaseRouter,
  updatePhaseRouter,
  reorderPhasesRouter,
  deletePhaseRouter,
  getPhaseFormSchemasRouter,
  getEffectiveProposalFormRouter,
  listPhaseInviteesRouter,
  addPhaseInviteeRouter,
  removePhaseInviteeRouter,
  resendPhaseInviteRouter,
  copyPhaseInviteesRouter,
);
