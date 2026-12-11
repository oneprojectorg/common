import { mergeRouters } from '../../../trpcFactory';
import { addPhaseInviteeRouter } from './addPhaseInvitee';
import { copyPhaseInviteesRouter } from './copyPhaseInvitees';
import { createPhaseRouter } from './createPhase';
import { deletePhaseRouter } from './deletePhase';
import { getEffectiveProposalFormRouter } from './getEffectiveProposalForm';
import { getPhaseFormSchemasRouter } from './getPhaseFormSchemas';
import { getPhaseInviteeCountsRouter } from './getPhaseInviteeCounts';
import { listPhaseInviteesRouter } from './listPhaseInvitees';
import { removePhaseInviteeRouter } from './removePhaseInvitee';
import { reorderPhasesRouter } from './reorderPhases';
import { resendPhaseInviteRouter } from './resendPhaseInvite';
import { sendPhaseInvitesRouter } from './sendPhaseInvites';
import { updatePhaseRouter } from './updatePhase';

export const phasesRouter = mergeRouters(
  createPhaseRouter,
  updatePhaseRouter,
  reorderPhasesRouter,
  deletePhaseRouter,
  getPhaseFormSchemasRouter,
  getEffectiveProposalFormRouter,
  listPhaseInviteesRouter,
  getPhaseInviteeCountsRouter,
  addPhaseInviteeRouter,
  removePhaseInviteeRouter,
  resendPhaseInviteRouter,
  copyPhaseInviteesRouter,
  sendPhaseInvitesRouter,
);
