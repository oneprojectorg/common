import {
  trackAdminSetProcess,
  trackAdminSetRubric,
  trackProcessLaunched,
} from '@op/analytics';
import { type TransactionType, db, eq } from '@op/db/client';
import {
  type ProcessInstance,
  ProcessStatus,
  decisionProcessTransitions,
  processInstances,
  profiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';
import { permission } from 'access-zones';

import {
  CommonError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils';
import { isRecord } from '../../utils/isRecord';
import { assertProfileAccess, assertProfileAdmin } from '../assert';
import { generateUniqueProfileSlug } from '../profile/utils';
import { assertCanStewardToProfile } from './assertCanStewardToProfile';
import { assertVoterCostField } from './assertVoterCostField';
import { parseComposedTemplateType } from './composeInstanceTemplate';
import { createTransitionsForProcess } from './createTransitionsForProcess';
import { sendDecisionInvites } from './decisionInvites';
import {
  type InstanceDataUpdate,
  type PhaseEndDateChange,
  getNormalizedCategories,
  getUpdatedInstanceData,
  hasNonPhaseUpdate,
  hasPhaseUpdates,
} from './getUpdatedInstanceData';
import { hasPendingSelection } from './hasPendingSelection';
import { getPhases } from './instancePhases';
import {
  type LockedProcessInstance,
  lockProcessInstanceOrThrow,
} from './lockProcessInstance';
import {
  type ProcessPhaseWithProfile,
  reconcilePhases,
  toInstanceDataPhase,
} from './phaseHelpers';
import { writeDevelopPlaceholder, writePhasesInTx } from './phaseWrites';
import { ensureProposalTaxonomyTerms } from './proposalTaxonomy';
import { schemaValidator } from './schemaValidator';
import type {
  DecisionInstanceData,
  DevelopPlaceholder,
  InstanceOverviewUpdate,
  PhaseInstanceData,
  PhaseOverride,
} from './schemas/instanceData';
import type { ProcessConfig } from './schemas/types';
import type { RubricTemplateSchema } from './types';
import { updateTransitionsForProcess } from './updateTransitionsForProcess';
import { hasAboutText } from './utils/aboutText';
import { isDecisionComplete } from './utils/decisionCompletion';
import { resolvePhaseKind } from './utils/phaseSettings';

/**
 * Updates a decision process instance.
 */
export const updateDecisionInstance = async ({
  instanceId,
  name,
  description,
  status,
  stewardProfileId,
  config,
  overview,
  phases,
  proposalTemplate,
  rubricTemplate,
  developPlaceholder,
  user,
}: {
  instanceId: string;
  name?: string;
  description?: string;
  status?: ProcessStatus;
  stewardProfileId?: string;
  /** Process-level configuration (e.g., hideBudget) */
  config?: ProcessConfig;
  /** Public-facing overview content (headline, short description, rich text body) */
  overview?: InstanceOverviewUpdate;
  /** The full ordered list: a phase left out is deleted. */
  phases?: PhaseOverride[];
  /** Proposal template (JSON Schema) */
  proposalTemplate?: Record<string, unknown>;
  /** Rubric template (JSON Schema defining evaluation criteria) */
  rubricTemplate?: RubricTemplateSchema;
  /** Where the develop placeholder sits; `null` removes it. Omit to keep it as stored. */
  developPlaceholder?: DevelopPlaceholder | null;
  user: User;
}) => {
  // Fetch existing instance
  const existingInstance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
  });

  if (!existingInstance) {
    throw new NotFoundError('Process instance', instanceId);
  }

  const { profileId } = existingInstance;
  if (!profileId) {
    throw new CommonError(
      'Decision instance does not have an associated profile',
    );
  }

  // Check if user has admin access on the decision instance's profile
  await assertProfileAccess({
    user,
    profileId,
    permissions: { decisions: permission.ADMIN },
  });

  assertValidTemplates({ proposalTemplate, rubricTemplate, phases });

  // Build update data
  const updateData: Record<string, unknown> = {};

  if (name !== undefined) {
    updateData.name = name;
  }

  if (description !== undefined) {
    updateData.description = description;
  }

  if (status !== undefined) {
    updateData.status = status;
  }

  if (
    stewardProfileId !== undefined &&
    stewardProfileId !== existingInstance.stewardProfileId
  ) {
    await assertCanChangeSteward({
      user,
      ownerProfileId: existingInstance.ownerProfileId,
    });

    await assertCanStewardToProfile({
      user,
      stewardProfileId,
      ownerProfileId: existingInstance.ownerProfileId,
    });

    updateData.stewardProfileId = stewardProfileId;
  }

  const instanceDataFields: InstanceDataUpdate = {
    config,
    overview,
    phases,
    proposalTemplate,
    rubricTemplate,
  };

  if (config !== undefined) {
    await ensureProposalTaxonomyTerms(
      getNormalizedCategories(config).map((category) => category.label),
    );
  }

  const hasDataUpdate =
    hasNonPhaseUpdate(instanceDataFields) ||
    hasPhaseUpdates(instanceDataFields);
  if (
    Object.keys(updateData).length === 0 &&
    !hasDataUpdate &&
    developPlaceholder === undefined
  ) {
    return {
      profile: await getDecisionProfile(profileId),
      phaseEndDateChanges: [],
      didPublish: false,
    };
  }

  // Use a transaction for updating the instance and transitions together
  const written = await db.transaction(async (tx) => {
    const locked = await lockProcessInstanceOrThrow({ db: tx, instanceId });
    const isBeingPublished =
      status === ProcessStatus.PUBLISHED &&
      locked.status === ProcessStatus.DRAFT;
    const nextStatus = status ?? locked.status;

    const saved: SavedInstanceData = hasDataUpdate
      ? await saveInstanceData({
          tx,
          instanceId,
          processId: existingInstance.processId,
          instance: { ...locked, status: nextStatus },
          storedStatus: locked.status,
          update: instanceDataFields,
        })
      : { phaseEndDateChanges: [] };

    if (
      isBeingPublished &&
      !hasAboutText({
        body: getStoredOverviewBody(saved.instanceData ?? locked.instanceData),
        description: description ?? locked.description,
      })
    ) {
      throw new ValidationError('Add a description before launching');
    }

    const publishedPhases = isBeingPublished
      ? await getPublishedPhases({ tx, instanceId, locked, saved })
      : [];

    if (status === ProcessStatus.COMPLETED) {
      if (
        locked.status !== ProcessStatus.PUBLISHED &&
        locked.status !== ProcessStatus.COMPLETED
      ) {
        throw new ValidationError('Only a published decision can be completed');
      }
      const { currentStateId } = locked;
      const nextPhases = saved.phases
        ? saved.phases.map(toInstanceDataPhase)
        : await getPhases({
            instance: { id: instanceId, instanceData: locked.instanceData },
            db: tx,
          });
      if (
        !currentStateId ||
        !isDecisionComplete({
          phases: nextPhases,
          currentStateId,
          now: new Date().toISOString(),
        })
      ) {
        throw new ValidationError(
          'A decision completes only in its ended last phase',
        );
      }
      if (
        await hasPendingSelection({
          dbClient: tx,
          instanceId,
          instanceData: locked.instanceData,
          currentStateId,
          phases: nextPhases,
        })
      ) {
        throw new ValidationError(
          'The selection into the last phase awaits an admin confirmation',
        );
      }
    }

    const revertsCompletion =
      status === undefined &&
      locked.status === ProcessStatus.COMPLETED &&
      saved.phases !== undefined &&
      !isDecisionComplete({
        phases: saved.phases.map(toInstanceDataPhase),
        currentStateId: locked.currentStateId,
        now: new Date().toISOString(),
      });

    // A draft starts on its first phase, whatever its current phase still names.
    const firstPhaseId = publishedPhases[0]?.phaseId;

    const [updatedInstance] = await tx
      .update(processInstances)
      .set({
        ...updateData,
        ...(revertsCompletion && { status: ProcessStatus.PUBLISHED }),
        ...(saved.instanceData && { instanceData: saved.instanceData }),
        ...(firstPhaseId && { currentStateId: firstPhaseId }),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(processInstances.id, instanceId))
      .returning();

    if (!updatedInstance) {
      throw new CommonError('Failed to update decision process instance');
    }

    // After the instanceData write above, which would overwrite it.
    if (developPlaceholder !== undefined) {
      await writeDevelopPlaceholder({
        tx,
        processInstanceId: instanceId,
        developPlaceholder: developPlaceholder ?? undefined,
      });
    }

    await updateDecisionProfile({
      tx,
      profileId,
      name,
      instanceName: name ?? existingInstance.name,
      isBeingPublished,
    });

    await syncTransitions({
      tx,
      updatedInstance,
      isDraft: nextStatus === ProcessStatus.DRAFT,
      isBeingPublished,
      phases: saved.phases,
    });

    return { ...saved, isBeingPublished, publishedPhases, updatedInstance };
  });

  const profile = await getDecisionProfile(profileId);

  if (written.isBeingPublished) {
    await sendQueuedInvites(profileId);
    waitUntil(trackAdminSetProcess(user.id, instanceId));
    const { stewardProfileId: launchedStewardProfileId, instanceData } =
      written.updatedInstance;
    waitUntil(
      (async () => {
        const organization = launchedStewardProfileId
          ? await db.query.organizations.findFirst({
              where: { profileId: launchedStewardProfileId },
              columns: { id: true },
            })
          : undefined;
        await trackProcessLaunched(user.id, instanceId, {
          process_type: parseComposedTemplateType(
            isRecord(instanceData) ? instanceData.templateId : undefined,
          ),
          owner_profile_id: existingInstance.ownerProfileId,
          organization_id: organization?.id,
          phase_count: written.publishedPhases.length,
          phase_kinds: written.publishedPhases.map(resolvePhaseKind),
        });
      })(),
    );
  }

  if (rubricTemplate !== undefined) {
    waitUntil(trackAdminSetRubric(user.id, instanceId));
  }

  return {
    profile,
    // The rows this save left, so the caller can skip reading them again.
    phaseRows: written.phases,
    phaseEndDateChanges: written.phaseEndDateChanges,
    didPublish: written.isBeingPublished,
  };
};

function getStoredOverviewBody(
  instanceData: unknown,
): string | Record<string, unknown> | undefined {
  if (!isRecord(instanceData) || !isRecord(instanceData.overview)) {
    return undefined;
  }
  const { body } = instanceData.overview;
  return typeof body === 'string' || isRecord(body) ? body : undefined;
}

function assertValidTemplates({
  proposalTemplate,
  rubricTemplate,
  phases,
}: {
  proposalTemplate?: Record<string, unknown>;
  rubricTemplate?: RubricTemplateSchema;
  phases?: PhaseOverride[];
}) {
  if (proposalTemplate !== undefined) {
    schemaValidator.validateJsonSchema(proposalTemplate);
  }

  if (rubricTemplate !== undefined) {
    schemaValidator.validateJsonSchema(rubricTemplate);
  }

  // A null phase rubric clears it, so there is nothing to validate.
  for (const phase of phases ?? []) {
    if (phase.rubricTemplate != null) {
      schemaValidator.validateJsonSchema(phase.rubricTemplate);
    }
  }
}

async function updateDecisionProfile({
  tx,
  profileId,
  name,
  instanceName,
  isBeingPublished,
}: {
  tx: TransactionType;
  profileId: string;
  name?: string;
  instanceName: string;
  isBeingPublished: boolean;
}) {
  const profileUpdate: Record<string, string> = {};

  if (name !== undefined) {
    profileUpdate.name = name;
  }

  // Drafts keep their UUID slug; publishing locks in a name-based one.
  if (isBeingPublished) {
    profileUpdate.slug = await generateUniqueProfileSlug({
      name: `decision-${instanceName}`,
      db: tx,
    });
  }

  if (Object.keys(profileUpdate).length > 0) {
    await tx
      .update(profiles)
      .set(profileUpdate)
      .where(eq(profiles.id, profileId));
  }
}

async function syncTransitions({
  tx,
  updatedInstance,
  isDraft,
  isBeingPublished,
  phases,
}: {
  tx: TransactionType;
  updatedInstance: ProcessInstance;
  isDraft: boolean;
  isBeingPublished: boolean;
  // Set only when the save rewrote the phase rows.
  phases?: ProcessPhaseWithProfile[];
}) {
  if (isDraft) {
    await tx
      .delete(decisionProcessTransitions)
      .where(
        eq(decisionProcessTransitions.processInstanceId, updatedInstance.id),
      );
  } else if (isBeingPublished) {
    await createTransitionsForProcess({
      processInstance: updatedInstance,
      phases,
      db: tx,
    });
  } else if (phases) {
    await updateTransitionsForProcess({
      processInstance: updatedInstance,
      phases,
      db: tx,
    });
  }
}

interface SavedInstanceData {
  instanceData?: DecisionInstanceData;
  phases?: ProcessPhaseWithProfile[];
  phaseEndDateChanges: PhaseEndDateChange[];
}

// Reuses the rows the save just wrote; reads them only when the save left phases alone.
async function getPublishedPhases({
  tx,
  instanceId,
  locked,
  saved,
}: {
  tx: TransactionType;
  instanceId: string;
  locked: LockedProcessInstance;
  saved: SavedInstanceData;
}): Promise<PhaseInstanceData[]> {
  if (saved.phases) {
    return saved.phases.map(toInstanceDataPhase);
  }

  return getPhases({
    instance: { id: instanceId, instanceData: locked.instanceData },
    db: tx,
  });
}

// Phases go to rows; instanceData keeps the phases it was created with.
async function saveInstanceData({
  tx,
  instanceId,
  processId,
  instance,
  storedStatus,
  update,
}: {
  tx: TransactionType;
  instanceId: string;
  processId: string | null;
  // The locked row, carrying the status this save leaves.
  instance: LockedProcessInstance;
  storedStatus: LockedProcessInstance['status'];
  update: InstanceDataUpdate;
}): Promise<SavedInstanceData> {
  const stored = instance.instanceData as DecisionInstanceData;

  if (!hasPhaseUpdates(update)) {
    const updated = getUpdatedInstanceData({
      existing: stored,
      existingPhases: [],
      update,
    });

    if (update.proposalTemplate) {
      const phases = await getPhases({
        instance: { id: instanceId, instanceData: stored },
        db: tx,
      });
      await assertVoterCostField({
        instanceData: { ...(updated.instanceData ?? stored), phases },
        processId,
      });
    }

    return {
      ...(updated.instanceData && { instanceData: updated.instanceData }),
      phaseEndDateChanges: [],
    };
  }

  const { result: updated, phases } = await writePhasesInTx({
    tx,
    processInstanceId: instanceId,
    locked: instance,
    storedStatus,
    syncTransitions: false,
    write: async (tx, { phases: rows }) => {
      const merged = getUpdatedInstanceData({
        existing: stored,
        existingPhases: rows.map(toInstanceDataPhase),
        update,
      });

      if (merged.phases) {
        await reconcilePhases({
          tx,
          processInstanceId: instanceId,
          existing: rows,
          phases: merged.phases,
        });
      }

      return merged;
    },
  });

  await assertVoterCostField({
    instanceData: {
      ...(updated.instanceData ?? stored),
      phases: phases.map(toInstanceDataPhase),
    },
    processId,
  });

  return {
    ...(updated.instanceData && { instanceData: updated.instanceData }),
    phases,
    phaseEndDateChanges: updated.phaseEndDateChanges,
  };
}

async function sendQueuedInvites(profileId: string) {
  const queuedInvites = await db.query.profileInvites.findMany({
    where: {
      profileId,
      notifiedAt: { isNull: true },
    },
    with: {
      profile: true,
      inviter: true,
    },
  });

  await sendDecisionInvites(queuedInvites);
}

async function assertCanChangeSteward({
  user,
  ownerProfileId,
}: {
  user: User;
  ownerProfileId: string | null;
}) {
  if (!ownerProfileId) {
    throw new UnauthorizedError(
      'Only the process owner can change the steward',
    );
  }

  await assertProfileAdmin({ user, profileId: ownerProfileId });
}

async function getDecisionProfile(profileId: string) {
  const profile = await db.query.profiles.findFirst({
    where: { id: profileId },
    with: {
      processInstance: true,
    },
  });

  if (!profile) {
    throw new CommonError('Failed to fetch decision profile');
  }

  return profile;
}
