import { db } from '@op/db/client';
import {
  decisionProcessSurveyResponses,
  decisionProcessSurveySubmitters,
} from '@op/db/schema';
import { type NormalizedRole, collapseRoles, permission } from 'access-zones';

import { NotFoundError, UnauthorizedError } from '../../utils';
import {
  DIRECT_PERMISSIONS_ROLE_ID,
  PHASE_PERMISSIONS_ROLE_ID,
  getIndividualProfileId,
} from '../access';
import { assertProfileAccess } from '../assert';
import { fromDecisionBitField } from './permissions';

export type SurveyInternalData = Record<string, unknown>;

interface ProcessInstanceForSurvey {
  id: string;
  profileId: string | null;
  ownerProfileId: string | null;
  status: string | null;
  currentStateId: string | null;
}

export interface SubmitProcessSurveyResponseInput {
  processInstanceId: string;
  internalData: SurveyInternalData;
  locale: string;
  authUserId: string;
}

export interface GetProcessSurveyResponseInput {
  processInstanceId: string;
  authUserId: string;
}

export interface ProcessSurveyResponseResult {
  hasResponded: boolean;
}

async function authorizeSurveyAccess({
  authUserId,
  processInstanceId,
}: {
  authUserId: string;
  processInstanceId: string;
}): Promise<{
  profileId: string;
  processInstance: ProcessInstanceForSurvey;
  roles: NormalizedRole[];
}> {
  const [profileId, processInstance] = await Promise.all([
    getIndividualProfileId(authUserId),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: {
        id: true,
        profileId: true,
        ownerProfileId: true,
        status: true,
        currentStateId: true,
      },
    }),
  ]);

  if (!processInstance) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  if (!processInstance.profileId) {
    throw new UnauthorizedError("You don't have access to do this");
  }

  const roles = await assertProfileAccess({
    user: { id: authUserId },
    profileId: processInstance.profileId,
    permissions: { decisions: permission.READ },
  });

  return { profileId, processInstance, roles };
}

function getSurveyMeta({
  processInstance,
  submittedByProfileId,
  roles: profileRoles,
  locale,
}: {
  processInstance: ProcessInstanceForSurvey;
  submittedByProfileId: string;
  roles: NormalizedRole[];
  locale: string;
}) {
  // Direct and phase permissions are not a role; they still count in
  // `capabilities`.
  const roles = profileRoles
    .filter(
      (role) =>
        role.id !== DIRECT_PERMISSIONS_ROLE_ID &&
        role.id !== PHASE_PERMISSIONS_ROLE_ID,
    )
    .map((role) => ({
      id: role.id,
      name: role.name,
    }));

  const decisionsBits = collapseRoles(profileRoles)['decisions'] ?? 0;

  return {
    roles,
    capabilities: fromDecisionBitField(decisionsBits),
    isOwner: processInstance.ownerProfileId === submittedByProfileId,
    processStatus: processInstance.status,
    phase: processInstance.currentStateId,
    locale,
  };
}

export const submitProcessSurveyResponse = async ({
  data,
}: {
  data: SubmitProcessSurveyResponseInput;
}): Promise<ProcessSurveyResponseResult> => {
  const { authUserId, processInstanceId, internalData, locale } = data;
  if (!authUserId) {
    throw new UnauthorizedError('User must be authenticated');
  }

  const { profileId, processInstance, roles } = await authorizeSurveyAccess({
    authUserId,
    processInstanceId,
  });

  const meta = getSurveyMeta({
    processInstance,
    submittedByProfileId: profileId,
    roles,
    locale,
  });

  const enrichedInternalData: SurveyInternalData = {
    ...internalData,
    _meta: meta,
  };

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(decisionProcessSurveySubmitters)
      .values({
        processInstanceId,
        submittedByProfileId: profileId,
      })
      .onConflictDoNothing({
        target: [
          decisionProcessSurveySubmitters.processInstanceId,
          decisionProcessSurveySubmitters.submittedByProfileId,
        ],
      })
      .returning({ id: decisionProcessSurveySubmitters.id });

    if (inserted.length === 0) {
      return;
    }

    await tx.insert(decisionProcessSurveyResponses).values({
      processInstanceId,
      internalData: enrichedInternalData,
    });
  });

  return { hasResponded: true };
};

export const getProcessSurveyResponse = async ({
  data,
}: {
  data: GetProcessSurveyResponseInput;
}): Promise<ProcessSurveyResponseResult> => {
  const { authUserId, processInstanceId } = data;
  if (!authUserId) {
    throw new UnauthorizedError('User must be authenticated');
  }

  const { profileId } = await authorizeSurveyAccess({
    authUserId,
    processInstanceId,
  });

  const existing = await db.query.decisionProcessSurveySubmitters.findFirst({
    where: {
      processInstanceId,
      submittedByProfileId: profileId,
    },
    columns: { id: true },
  });

  return { hasResponded: !!existing };
};
