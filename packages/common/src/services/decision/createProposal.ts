import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { NotFoundError, ValidationError } from '../../utils';
import {
  assertInstanceProfileAccess,
  invalidateProfileUserAccessCache,
} from '../access';
import { assertDecisionOpen } from './assertDecisionOpen';
import { assertProposalsAllowed } from './assertProposalsAllowed';
import { invalidateDecisionInstance } from './decisionCache';
import { insertProposalDraft } from './insertProposalDraft';
import { getPhases } from './instancePhases';
import { decisionPermission } from './permissions';
import type { ProposalDataInput } from './proposalDataSchema';
import { resolveProposalDraftInputs } from './proposalDraftInputs';
import { ensureVisitorPseudonym } from './setProcessVisibility';
import { assertInstancePhase } from './utils/instance';

export interface CreateProposalInput {
  processInstanceId: string;
  proposalData: ProposalDataInput;
  attachmentIds?: string[];
}

export const createProposal = async ({
  data,
  user,
}: {
  data: CreateProposalInput;
  user: User;
}) => {
  const authUserId = user.id;

  // Verify the process instance exists
  const instance = await db.query.processInstances.findFirst({
    where: { id: data.processInstanceId },
  });

  if (!instance) {
    throw new NotFoundError('Process instance', data.processInstanceId);
  }

  const [phases] = await Promise.all([
    getPhases({ instance }),
    assertInstanceProfileAccess({
      user: { id: authUserId },
      instance,
      profilePermissions: [
        { profile: permission.ADMIN },
        { decisions: decisionPermission.SUBMIT_PROPOSALS },
      ],
      orgFallbackPermissions: { profile: permission.ADMIN },
    }),
  ]);

  assertDecisionOpen({ status: instance.status });

  const currentPhaseId = instance.currentStateId;

  if (!currentPhaseId) {
    throw new ValidationError('Invalid phase in process instance');
  }

  assertProposalsAllowed({
    phases,
    phaseId: currentPhaseId,
  });

  const currentPhase = assertInstancePhase({
    instance: { phases },
    phaseId: currentPhaseId,
  });

  const draftInputs = await resolveProposalDraftInputs({
    authUserId,
    instanceProfileId: instance.profileId,
    phase: currentPhase,
    proposalData: data.proposalData,
  });

  const { createdProposal, madeAnonymous } = await db.transaction(
    async (tx) => {
      const madeAnonymous = await ensureVisitorPseudonym({
        instance,
        user,
        db: tx,
      });
      const createdProposal = await insertProposalDraft({
        tx,
        user,
        processInstanceId: data.processInstanceId,
        proposalData: data.proposalData,
        attachmentIds: data.attachmentIds,
        ...draftInputs,
      });
      return { createdProposal, madeAnonymous };
    },
  );
  if (madeAnonymous) {
    await invalidateDecisionInstance(instance.id);
  }

  // The author's cached `user` entry predates this membership.
  await invalidateProfileUserAccessCache({
    authUserId,
    profileId: createdProposal.profileId,
  });

  return createdProposal;
};
