import { db } from '@op/db/client';
import {
  EntityType,
  ProcessStatus,
  processInstances,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'crypto';

import { CommonError, UnauthorizedError } from '../../utils';
import { invalidateProfileUserAccessCache } from '../access';
import { assertUserByAuthId } from '../assert';
import { createDefaultDecisionRoles } from './decisionRoles';
import { getTemplate } from './getTemplate';
import {
  attachPhaseForms,
  attachPhaseRubricForms,
  withoutPhaseRubric,
} from './phaseFormSchemas';
import { reconcilePhases } from './phaseHelpers';
import { resolveInstanceTemplate } from './resolveProposalTemplate';
import type { DecisionInstanceData } from './schemas/instanceData';
import { createInstanceDataFromTemplate } from './schemas/instanceData';

export type CreateDecisionInstanceOptions = {
  processId: string | null;
  instanceData: DecisionInstanceData;
  name: string;
  description?: string;
  ownerProfileId: string;
  /** Defaults to ownerProfileId when not provided */
  stewardProfileId?: string;
  creatorAuthUserId: string;
  creatorEmail: string;
  /** Defaults to DRAFT */
  status?: ProcessStatus;
  /** Omitted, no phase gets a proposal form row: the legacy builder edits the instance's template. Rubrics get rows either way. */
  phaseForms?: PhaseFormOptions;
};

export type PhaseFormOptions = Pick<
  Parameters<typeof attachPhaseForms>[0],
  'phaseIds' | 'formByPhaseId'
>;

export const createDecisionInstance = async ({
  processId,
  instanceData,
  name,
  description,
  ownerProfileId,
  stewardProfileId = ownerProfileId,
  creatorAuthUserId,
  creatorEmail,
  status = ProcessStatus.DRAFT,
  phaseForms,
}: CreateDecisionInstanceOptions) => {
  const instanceTemplate = phaseForms
    ? await resolveInstanceTemplate({ instanceData, processId })
    : null;

  const instanceProfileId = await db.transaction(async (tx) => {
    // Create a DECISION profile for the instance
    const slug = `decision-${randomUUID()}`;

    const [instanceProfile] = await tx
      .insert(profiles)
      .values({
        type: EntityType.DECISION,
        name,
        slug,
      })
      .returning();

    if (!instanceProfile) {
      throw new CommonError('Failed to create decision instance profile');
    }

    // Create the instance
    const [newInstance] = await tx
      .insert(processInstances)
      .values({
        processId,
        name,
        description,
        // TODO: leave phases out once instanceData.phases is dropped.
        // With phase forms, each phase rubric is a form row and not stored here.
        instanceData: phaseForms
          ? {
              ...instanceData,
              phases: instanceData.phases.map(withoutPhaseRubric),
            }
          : instanceData,
        currentStateId: instanceData.phases[0]?.phaseId ?? null,
        ownerProfileId,
        stewardProfileId,
        profileId: instanceProfile.id,
        status,
      })
      .returning();

    if (!newInstance) {
      throw new CommonError('Failed to create decision process instance');
    }

    await reconcilePhases({
      tx,
      processInstanceId: newInstance.id,
      existing: [],
      phases: phaseForms
        ? await attachPhaseForms({
            tx,
            processInstanceId: newInstance.id,
            phases: instanceData.phases,
            instanceTemplate,
            ...phaseForms,
          })
        : await attachPhaseRubricForms({
            tx,
            processInstanceId: newInstance.id,
            phases: instanceData.phases,
            instanceRubric: instanceData.rubricTemplate,
          }),
    });

    const { admin: adminRole } = await createDefaultDecisionRoles({
      profileId: instanceProfile.id,
      db: tx,
    });

    // Add the creator as a profile user with Admin role
    const [newProfileUser] = await tx
      .insert(profileUsers)
      .values({
        profileId: instanceProfile.id,
        authUserId: creatorAuthUserId,
        email: creatorEmail,
        isOwner: true,
      })
      .returning();

    if (!newProfileUser) {
      throw new CommonError('Failed to add creator as profile user');
    }

    await tx.insert(profileUserToAccessRoles).values({
      profileUserId: newProfileUser.id,
      accessRoleId: adminRole.id,
    });

    return instanceProfile.id;
  });

  // The creator's cached `user` entry predates this membership.
  await invalidateProfileUserAccessCache({
    authUserId: creatorAuthUserId,
    profileId: instanceProfileId,
  });

  // Note: Transitions are NOT created here because the instance is created as DRAFT.
  // Transitions are created when the instance is published via updateDecisionInstance.

  // Fetch the profile with processInstance joined for the response
  const profile = await db.query.profiles.findFirst({
    where: { id: instanceProfileId },
    with: {
      processInstance: true,
    },
  });

  if (!profile) {
    throw new CommonError('Failed to fetch created decision profile');
  }

  return profile;
};

/** Options for the public instance creation function (requires User) */
export type CreateInstanceFromTemplateOptions = {
  templateId: string;
  name: string;
  user: User;
};

export type InstanceCreator = Pick<
  CreateDecisionInstanceOptions,
  'ownerProfileId' | 'stewardProfileId' | 'creatorAuthUserId' | 'creatorEmail'
>;

/** Who a new decision belongs to, as every create path resolves it. */
export const resolveInstanceCreator = async (
  user: User,
): Promise<InstanceCreator> => {
  const dbUser = await assertUserByAuthId(
    user.id,
    new UnauthorizedError('User must be authenticated'),
  );

  // Owner is always the individual creator. Steward is the profile the user is
  // acting as (an org when in org context, otherwise the individual themselves).
  const ownerProfileId = dbUser.profileId;
  if (!ownerProfileId) {
    // TODO: profileId should not be nullable in the schema
    throw new UnauthorizedError('User must have a profile');
  }
  const stewardProfileId = dbUser.currentProfileId ?? ownerProfileId;

  // TODO: This shouldn't be a requirement in the future and we need to resolve that (SMS accounts for instance)
  if (!user.email) {
    throw new CommonError(
      'Failed to create decision process instance. User email was missing',
    );
  }

  return {
    ownerProfileId,
    stewardProfileId,
    creatorAuthUserId: user.id,
    creatorEmail: user.email,
  };
};

/**
 * Creates a decision process instance from a template.
 * Validates the user, fetches the template, and delegates to createDecisionInstance.
 */
export const createInstanceFromTemplate = async ({
  templateId,
  name,
  user,
}: CreateInstanceFromTemplateOptions) => {
  const creator = await resolveInstanceCreator(user);
  const template = await getTemplate(templateId);
  const instanceData = createInstanceDataFromTemplate({ template });

  return createDecisionInstance({
    ...creator,
    processId: templateId,
    instanceData,
    name,
  });
};
