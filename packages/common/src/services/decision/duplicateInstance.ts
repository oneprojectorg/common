import { type DbClient, db as defaultDb, eq } from '@op/db/client';
import {
  type ProcessInstance,
  accessRolePermissionsOnAccessZones,
  accessRoles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { checkPermission, permission } from 'access-zones';

import { CommonError, NotFoundError, UnauthorizedError } from '../../utils';
import { getProfileAccessRolesWithOrgFallback } from '../access';
import { assertProfileAccess, assertUserByAuthId } from '../assert';
import { createDecisionInstance } from './createInstanceFromTemplate';
import { resolvePhases } from './instancePhases';
import type { CopiedForm, ProposalFormOptions } from './phaseFormSchemas';
import { resolvePhaseProposalFormSchema } from './resolveProposalFormSchema';
import type {
  DecisionInstanceData,
  InstanceOverview,
  NewDecisionInstanceData,
  NewPhaseInstanceData,
  PhaseInstanceData,
} from './schemas/instanceData';
import type { ProcessConfig } from './schemas/types';
import type { FormJsonSchema } from './types';
import {
  findPhaseFormSchemaLink,
  getPhaseFormSchemaId,
} from './utils/getPhaseFormSchemaId';

export type DuplicateInstanceIncludeFlags = {
  processSettings: boolean;
  phases: boolean;
  proposalCategories: boolean;
  proposalTemplate: boolean;
  reviewSettings: boolean;
  reviewRubric: boolean;
  roles: boolean;
};

type SourceWithPhases = Pick<ProcessInstance, 'instanceData' | 'processId'> & {
  phases: PhaseInstanceData[];
};

export type DuplicateInstanceOptions = {
  instanceId: string;
  name: string;
  stewardProfileId?: string;
  include: DuplicateInstanceIncludeFlags;
  user: User;
};

/**
 * Duplicates a process instance into a new draft.
 * Validates the user, checks admin access on the source instance,
 * and delegates creation to createDecisionInstance.
 */
export const duplicateInstance = async ({
  instanceId,
  name,
  stewardProfileId,
  include,
  user,
}: DuplicateInstanceOptions) => {
  const dbUser = await assertUserByAuthId(
    user.id,
    new UnauthorizedError('User must be authenticated'),
  );

  // Owner is always the individual creator.
  const ownerProfileId = dbUser.profileId;
  if (!ownerProfileId) {
    throw new UnauthorizedError('User must have a profile');
  }

  // Not `currentProfileId`: that is a last-viewed pointer, so the copy could
  // land off the duplicating user's process list.
  const resolvedStewardProfileId = stewardProfileId ?? ownerProfileId;

  if (!user.email) {
    throw new CommonError(
      'Failed to duplicate decision process instance. User email was missing',
    );
  }

  // Fetch source instance
  const sourceInstance = await defaultDb.query.processInstances.findFirst({
    where: { id: instanceId },
  });

  if (!sourceInstance) {
    throw new NotFoundError('Process instance', instanceId);
  }

  if (!sourceInstance.profileId) {
    throw new CommonError('Source instance has no profile');
  }

  // Verify the caller has admin access on the source instance
  await assertProfileAccess({
    user,
    profileId: sourceInstance.profileId,
    permissions: { decisions: permission.ADMIN },
  });

  // Org-fallback because org grants live on organizationUsers, not
  // profileUsers; the caller's own profile skips the check, having no role row.
  if (resolvedStewardProfileId !== ownerProfileId) {
    const stewardRoles = await getProfileAccessRolesWithOrgFallback({
      user,
      profileId: resolvedStewardProfileId,
    });

    if (!checkPermission({ profile: permission.ADMIN }, stewardRoles)) {
      throw new UnauthorizedError(
        'Not authorized to steward a process to this profile',
      );
    }
  }

  const source = await resolvePhases({ instance: sourceInstance });
  const sourceData = source.instanceData as DecisionInstanceData | null;
  if (!sourceData) {
    throw new CommonError('Source instance has no instance data');
  }

  // The copy's blob carries the source's resolved phases.
  const newInstanceData = buildInstanceData(
    { ...sourceData, phases: source.phases },
    include,
  );

  // Delegate core creation (profile, instance, default roles, profile user)
  const profile = await createDecisionInstance({
    phaseForms: await getPhaseFormsToCopy({
      source: { ...sourceInstance, phases: source.phases },
      include,
    }),
    processId: sourceInstance.processId,
    name,
    description: sourceInstance.description ?? undefined,
    ownerProfileId,
    stewardProfileId: resolvedStewardProfileId,
    creatorAuthUserId: user.id,
    creatorEmail: user.email,
    instanceData: newInstanceData,
  });

  // Copy custom roles from source if requested (separate step because
  // custom role copying works with raw DB records, not CustomRoleDefinition)
  if (include.roles && profile.processInstance) {
    await copyCustomRoles({
      sourceProfileId: sourceInstance.profileId,
      targetProfileId: profile.id,
    });
  }

  return profile;
};

/**
 * A source phase with a form row gets a row of its own in the copy, never the
 * source's: an edit to one would change the other's proposals.
 */
async function getPhaseFormsToCopy({
  source,
  include,
}: {
  source: SourceWithPhases;
  include: DuplicateInstanceIncludeFlags;
}): Promise<ProposalFormOptions> {
  const phaseIds = source.phases
    .filter(
      (phase) => getPhaseFormSchemaId({ phase, type: 'proposal' }) !== null,
    )
    .map((phase) => phase.phaseId);

  const resolved = include.proposalTemplate
    ? await Promise.all(
        phaseIds.map((phaseId) =>
          resolvePhaseProposalFormSchema({ instance: source, phaseId }),
        ),
      )
    : [];
  const formByPhaseId = new Map<string, CopiedForm>();
  resolved.forEach((form, index) => {
    const phaseId = phaseIds[index];
    if (form?.formSchemaName && phaseId) {
      formByPhaseId.set(phaseId, {
        name: form.formSchemaName,
        schema: form.schema,
      });
    }
  });

  return { phaseIds: new Set(phaseIds), formByPhaseId };
}

/** Category-related config keys */
const CATEGORY_KEYS = [
  'categories',
  'requireCategorySelection',
  'allowMultipleCategories',
  'organizeByCategories',
] as const;

/**
 * Builds the new instance data by selectively copying from the source
 * based on include flags.
 */
function buildInstanceData(
  source: DecisionInstanceData,
  include: DuplicateInstanceIncludeFlags,
): NewDecisionInstanceData {
  // Always copy template reference metadata
  const base: NewDecisionInstanceData = {
    templateId: source.templateId,
    templateVersion: source.templateVersion,
    templateName: source.templateName,
    templateDescription: source.templateDescription,
    phases: [],
  };

  // Phase ids are copied as they are, so the anchor phase exists in the copy.
  if (source.developPlaceholder) {
    base.developPlaceholder = source.developPlaceholder;
  }

  const config = copyConfig(source, include);
  if (config) {
    base.config = config;
  }

  if (include.processSettings) {
    const overview = copyOverview(source);
    if (overview) {
      base.overview = overview;
    }

    if (source.fieldValues) {
      base.fieldValues = source.fieldValues;
    }
  }

  // Phases
  if (include.phases && source.phases.length > 0) {
    base.phases = source.phases.map((phase) =>
      copyPhaseDetails(phase, include),
    );
  } else if (source.phases.length > 0) {
    // Even without phase details, we need at least minimal phase references
    base.phases = source.phases.map((phase) =>
      copyPhaseReference(phase, include),
    );
  }

  // Proposal template
  if (include.proposalTemplate && source.proposalTemplate) {
    base.proposalTemplate = source.proposalTemplate;
  }

  // Review rubric
  if (include.reviewRubric && source.rubricTemplate) {
    base.rubricTemplate = source.rubricTemplate;
  }

  return base;
}

function copyConfig(
  source: DecisionInstanceData,
  include: DuplicateInstanceIncludeFlags,
): ProcessConfig | undefined {
  if (!source.config) {
    return undefined;
  }

  if (include.processSettings) {
    return include.proposalCategories
      ? { ...source.config }
      : withoutCategoryFields(source.config);
  }

  return include.proposalCategories
    ? onlyCategoryFields(source.config)
    : undefined;
}

function withoutCategoryFields(source: ProcessConfig): ProcessConfig {
  const config: ProcessConfig = { ...source };
  for (const key of CATEGORY_KEYS) {
    delete config[key];
  }
  return config;
}

function onlyCategoryFields(source: ProcessConfig): ProcessConfig {
  const config: ProcessConfig = {};
  for (const key of CATEGORY_KEYS) {
    copyConfigKey(config, source, key);
  }
  return config;
}

function copyConfigKey<K extends keyof ProcessConfig>(
  target: ProcessConfig,
  source: ProcessConfig,
  key: K,
): void {
  if (source[key] !== undefined) {
    target[key] = source[key];
  }
}

// The hero image lives under the source's storage prefix; sharing the path lets one delete the other's.
function copyOverview(
  source: DecisionInstanceData,
): InstanceOverview | undefined {
  if (!source.overview) {
    return undefined;
  }

  const overview: InstanceOverview = { ...source.overview };
  delete overview.heroImage;

  return Object.keys(overview).length > 0 ? overview : undefined;
}

function copyPhaseDetails(
  phase: PhaseInstanceData,
  include: DuplicateInstanceIncludeFlags,
): NewPhaseInstanceData {
  const copied: NewPhaseInstanceData = {
    phaseId: phase.phaseId,
    name: phase.name,
    description: phase.description,
    headline: phase.headline,
    additionalInfo: phase.additionalInfo,
    settingsSchema: phase.settingsSchema,
    settings: phase.settings,
    selectionPipeline: phase.selectionPipeline,
  };

  if (include.reviewSettings) {
    copied.rules = phase.rules;
  } else if (phase.rules?.advancement || phase.rules?.results) {
    // How the phase advances and shows its results are not review settings.
    copied.rules = {
      advancement: phase.rules.advancement,
      results: phase.rules.results,
    };
  }

  const rubric = getCopiedRubric(phase, include);
  if (rubric) {
    copied.reviewFormSchema = rubric;
  }

  return copied;
}

function copyPhaseReference(
  phase: PhaseInstanceData,
  include: DuplicateInstanceIncludeFlags,
): NewPhaseInstanceData {
  const rubric = getCopiedRubric(phase, include);
  return {
    phaseId: phase.phaseId,
    name: phase.name,
    ...(rubric ? { reviewFormSchema: rubric } : {}),
  };
}

function getCopiedRubric(
  phase: PhaseInstanceData,
  include: DuplicateInstanceIncludeFlags,
): FormJsonSchema | undefined {
  return include.reviewRubric
    ? findPhaseFormSchemaLink({ phase, type: 'review' })?.schema
    : undefined;
}

/**
 * Copies custom roles (non-Admin, non-Participant) from source to target profile,
 * preserving their zone permissions.
 */
async function copyCustomRoles({
  sourceProfileId,
  targetProfileId,
  db = defaultDb,
}: {
  sourceProfileId: string;
  targetProfileId: string;
  db?: DbClient;
}) {
  // Fetch all roles for the source profile with their zone permissions
  const sourceRoles = await db._query.accessRoles.findMany({
    where: eq(accessRoles.profileId, sourceProfileId),
    with: {
      zonePermissions: true,
    },
  });

  // Filter to custom roles only (skip default Admin and Participant)
  const customRoles = sourceRoles.filter(
    (role) => role.name !== 'Admin' && role.name !== 'Participant',
  );

  for (const role of customRoles) {
    // Create the role on the new profile
    const [newRole] = await db
      .insert(accessRoles)
      .values({
        name: role.name,
        description: role.description,
        profileId: targetProfileId,
      })
      .returning();

    if (!newRole) {
      throw new CommonError(`Failed to create custom role: ${role.name}`);
    }

    // Copy zone permissions. Rows on profile-scoped roles are always global
    // (NULL profileId) — the role itself is the scope.
    if (role.zonePermissions.length > 0) {
      await db.insert(accessRolePermissionsOnAccessZones).values(
        role.zonePermissions.map((zp) => ({
          accessRoleId: newRole.id,
          accessZoneId: zp.accessZoneId,
          permission: zp.permission,
        })),
      );
    }
  }
}
