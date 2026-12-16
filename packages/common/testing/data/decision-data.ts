import { GLOBAL_USER_PUBLIC } from '@op/core';
import {
  EntityType,
  ProcessPhaseFormSchemaType,
  ProcessStatus,
  ProfileRelationshipType,
  ProposalStatus,
  accessRolePermissionsOnAccessZones,
  accessRoles,
  customForms,
  decisionBoundaries,
  decisionPhoneNumbers,
  decisionProcesses,
  formSchemas,
  processInstances,
  processPhaseFormSchemas,
  processPhases,
  profileRelationships,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  proposals,
  users,
} from '@op/db/schema';
import {
  DECISION_BITS,
  PERMISSIONS,
  ROLES,
  ZONES,
} from '@op/db/seedData/accessControl';
import { db, eq } from '@op/db/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import type {
  DecisionSchemaDefinition,
  ProposalTemplateSchema,
  FormJsonSchema,
} from '../../src';
import {
  addUserToOrganization,
  createOrganization,
  createUser,
  generateTestEmail,
} from './test-data';

/** Well-known slug for the seeded decision template profile */
export const SEEDED_TEMPLATE_PROFILE_SLUG = 'decision-template-library';

/** Well-known name for the seeded Simple Voting template */
export const SEEDED_SIMPLE_VOTING_TEMPLATE_NAME = 'Simple Voting';

/**
 * A simple voting schema for testing.
 */
export const testSimpleVotingSchema = {
  id: 'simple',
  version: '1.0.0',
  name: 'Simple Voting',
  description:
    'Basic approval voting where members vote for multiple proposals.',
  proposalTemplate: {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        title: 'Proposal title',
        'x-format': 'short-text',
      },
      summary: {
        type: 'string',
        title: 'Proposal summary',
        'x-format': 'long-text',
      },
      budget: {
        type: 'object',
        title: 'Budget',
        'x-format': 'money',
        properties: {
          amount: { type: 'number' },
          currency: { type: 'string', default: 'USD' },
        },
      },
    },
    'x-field-order': ['title', 'budget', 'summary'],
    required: ['title', 'summary'],
  },
  phases: [
    {
      id: 'submission',
      name: 'Proposal Submission',
      description: 'Members submit proposals for consideration.',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'date' as const, endDate: '2026-01-01' },
      },
    },
    {
      id: 'review',
      name: 'Review & Shortlist',
      description: 'Reviewers evaluate and shortlist proposals.',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'date' as const, endDate: '2026-01-02' },
      },
    },
    {
      id: 'voting',
      name: 'Voting',
      description: 'Members vote on shortlisted proposals.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: { method: 'date' as const, endDate: '2026-01-03' },
      },
    },
    {
      id: 'results',
      name: 'Results',
      description: 'View final results and winning proposals.',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'date' as const, endDate: '2026-01-04' },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * A minimal test schema with just two phases for simpler unit tests.
 */
export const testMinimalSchema = {
  id: 'test-schema',
  version: '1.0.0',
  name: 'Test Schema',
  description: 'A simple schema for testing',
  phases: [
    {
      id: 'initial',
      name: 'Initial Phase',
      description: 'The starting phase',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const, needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0' as const, blocks: [] },
    },
    {
      id: 'final',
      name: 'Final Phase',
      description: 'The ending phase',
      rules: {
        proposals: { submit: false },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

/**
 * `testMinimalSchema` with a develop rule on the final phase, which also keeps
 * ordinary submissions open.
 */
export const testDevelopSchema = {
  ...testMinimalSchema,
  id: 'test-develop-schema',
  name: 'Test Develop Schema',
  phases: [
    testMinimalSchema.phases[0],
    {
      ...testMinimalSchema.phases[1],
      rules: {
        ...testMinimalSchema.phases[1].rules,
        proposals: { submit: true, develop: true },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

export const testVotingPhaseSchema = {
  id: 'test-voting',
  version: '1.0.0',
  name: 'Test Voting Schema',
  description: 'Schema for testing voting phase',
  phases: [
    {
      id: 'voting',
      name: 'Voting',
      description: 'Members vote.',
      rules: {
        proposals: { submit: false },
        voting: { submit: true },
        advancement: { method: 'manual' as const },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

/** Submission phase followed by a review phase (`proposals.review: true`). */
export const testReviewPhaseSchema = {
  id: 'test-review',
  version: '1.0.0',
  name: 'Test Review Schema',
  description: 'Schema for testing a review phase',
  phases: [
    {
      id: 'submission',
      name: 'Proposal Submission',
      description: 'Members submit proposals.',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
    {
      id: 'review',
      name: 'Review',
      description: 'Reviewers evaluate proposals.',
      rules: {
        proposals: { submit: false, review: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const },
      },
    },
  ],
} satisfies DecisionSchemaDefinition;

/** One scored criterion: enough for a review screen to render its form. */
export const testReviewFormSchema = {
  type: 'object',
  required: ['feasibility'],
  'x-field-order': ['feasibility'],
  properties: {
    feasibility: {
      type: 'integer',
      title: 'Feasibility',
      'x-format': 'dropdown',
      minimum: 1,
      maximum: 3,
      oneOf: [
        { const: 1, title: '1' },
        { const: 2, title: '2' },
        { const: 3, title: '3' },
      ],
    },
  },
} as const satisfies FormJsonSchema;

export interface CreateDecisionProcessOptions {
  /** Profile ID of the user creating the process */
  createdByProfileId: string;
  /** Optional name for the process (auto-generated if not provided) */
  name?: string;
  /** Optional description for the process */
  description?: string;
  /** Schema to use for the process (defaults to testSimpleVotingSchema) */
  schema?: DecisionSchemaDefinition;
}

export interface CreateDecisionProcessResult {
  id: string;
  name: string;
  description: string | null;
  processSchema: DecisionSchemaDefinition;
  createdByProfileId: string;
  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * Creates a decision process template for testing.
 * Returns the created process record with all fields.
 */
export async function createDecisionProcess(
  opts: CreateDecisionProcessOptions,
): Promise<CreateDecisionProcessResult> {
  const {
    createdByProfileId,
    name = `Test Process ${randomUUID().slice(0, 8)}`,
    description,
    schema = testSimpleVotingSchema,
  } = opts;

  const [processRecord] = await db
    .insert(decisionProcesses)
    .values({
      name,
      description: description ?? schema.description,
      processSchema: schema,
      createdByProfileId,
    })
    .returning();

  if (!processRecord) {
    throw new Error('Failed to create decision process');
  }

  return {
    id: processRecord.id,
    name: processRecord.name,
    description: processRecord.description,
    processSchema: processRecord.processSchema as DecisionSchemaDefinition,
    createdByProfileId: processRecord.createdByProfileId,
    createdAt: processRecord.createdAt,
    updatedAt: processRecord.updatedAt,
  };
}

export interface CreateDecisionInstanceOptions {
  /** ID of the decision process template */
  processId: string;
  /** Profile ID of the organization/entity that owns this instance */
  ownerProfileId: string;
  /** Auth user ID to grant access to */
  authUserId: string;
  /** Email of the user to grant access to */
  email: string | null;
  /** Optional name for the instance (auto-generated if not provided) */
  name?: string;
  /** Schema to use for generating instance data (defaults to testSimpleVotingSchema) */
  schema?: DecisionSchemaDefinition;
  /** Status of the instance (defaults to PUBLISHED) */
  status?: ProcessStatus;
  /** Whether to grant admin access (defaults to true) */
  grantAdminAccess?: boolean;
  /** Optional override for proposalTemplate in instanceData (for testing legacy templates) */
  proposalTemplate?: ProposalTemplateSchema;
  /** Optional explicit slug. When omitted, a unique `test-instance-<uuid>` slug is generated. */
  slug?: string;
  /**
   * Per-phase `headline` overrides, keyed by phase id. `headline` is an
   * instance-level override (it has no place in the schema's PhaseDefinition),
   * so this is the only way to seed one. An empty string is meaningful — the
   * API rejects one now, but rows written before it does still hold `''`.
   */
  phaseHeadlines?: Record<string, string>;
  /** Phase the instance starts in. Defaults to the schema's first phase. */
  currentStateId?: string;
  /** Rubric every phase gets as its own review form, which writes phase rows; a review screen needs one. */
  reviewFormSchema?: FormJsonSchema;
  phaseSettings?: Record<string, Record<string, unknown>>;
  /**
   * Also writes the phases as `decision_process_phases` rows. The process
   * admin reorders and deletes stored phases only.
   */
  storePhaseRows?: boolean;
  /**
   * Gives one phase its own proposal form row, as the process builder does,
   * and leaves `instanceData.proposalTemplate` out. Writes phase rows.
   */
  proposalForm?: { phaseId: string; schema: ProposalTemplateSchema };
}

export interface CreateDecisionInstanceResult {
  instance: typeof processInstances.$inferSelect;
  profileId: string;
  slug: string;
  name: string;
  /** Profile slug of each stored phase, keyed by phase id; empty without `storePhaseRows`. */
  phaseSlugs: Record<string, string>;
  /** Id of the `proposalForm` row; null without `proposalForm`. */
  proposalFormSchemaId: string | null;
}

/**
 * Creates a decision instance with proper profile and user access.
 * This creates:
 * - A profile for the decision instance (EntityType.DECISION)
 * - A process instance record linked to the process template
 * - Profile user access for the specified user
 */
export async function createDecisionInstance(
  opts: CreateDecisionInstanceOptions,
): Promise<CreateDecisionInstanceResult> {
  const {
    processId,
    ownerProfileId,
    authUserId,
    email,
    name = `Test Instance ${randomUUID()}`,
    schema = testSimpleVotingSchema,
    status = ProcessStatus.PUBLISHED,
    grantAdminAccess = true,
    proposalTemplate: proposalTemplateOverride,
    slug,
    phaseHeadlines,
    currentStateId,
    reviewFormSchema,
    phaseSettings,
    storePhaseRows = false,
    proposalForm,
  } = opts;

  if (proposalForm && proposalTemplateOverride) {
    throw new Error('Pass either proposalForm or proposalTemplate, not both');
  }

  const instanceSlug = slug ?? `test-instance-${randomUUID()}`;
  const firstPhaseId = schema.phases[0]?.id ?? 'submission';

  // 1. Create a profile for the process instance with DECISION type
  const [instanceProfile] = await db
    .insert(profiles)
    .values({
      name,
      slug: instanceSlug,
      type: EntityType.DECISION,
    })
    .returning();

  if (!instanceProfile) {
    throw new Error('Failed to create instance profile');
  }

  // 2. Create the process instance with proper instanceData structure
  const instanceData = {
    templateId: schema.id,
    templateVersion: schema.version,
    templateName: schema.name,
    templateDescription: schema.description,
    phases: schema.phases.map((phase, index) => ({
      phaseId: phase.id,
      name: phase.name,
      description: phase.description,
      rules: phase.rules,
      headline: phaseHeadlines?.[phase.id],
      settings: phaseSettings?.[phase.id],
      selectionPipeline:
        'selectionPipeline' in phase ? phase.selectionPipeline : undefined,
      startDate: new Date(
        Date.now() + index * 7 * 24 * 60 * 60 * 1000,
      ).toISOString(),
      endDate: new Date(
        Date.now() + (index + 1) * 7 * 24 * 60 * 60 * 1000,
      ).toISOString(),
    })),
    proposalTemplate: proposalTemplateOverride ?? {
      type: 'object' as const,
      required: ['title'],
      'x-field-order': ['title', 'budget', 'summary'],
      properties: {
        title: {
          type: 'string' as const,
          title: 'Title',
          'x-format': 'short-text',
        },
        budget: {
          type: 'object' as const,
          title: 'Budget',
          'x-format': 'money',
          properties: {
            amount: { type: 'number' as const },
            currency: { type: 'string' as const, default: 'USD' },
          },
        },
        summary: {
          type: 'string' as const,
          title: 'Summary',
          'x-format': 'long-text',
        },
      },
    },
  };

  const [processInstance] = await db
    .insert(processInstances)
    .values({
      name,
      processId,
      profileId: instanceProfile.id,
      instanceData: proposalForm
        ? { ...instanceData, proposalTemplate: undefined }
        : instanceData,
      currentStateId: currentStateId ?? firstPhaseId,
      status,
      ownerProfileId,
      stewardProfileId: ownerProfileId,
    })
    .returning();

  if (!processInstance) {
    throw new Error('Failed to create process instance');
  }

  const phaseRows =
    storePhaseRows || proposalForm
      ? await insertPhaseRows({
          processInstanceId: processInstance.id,
          phases: instanceData.phases,
        })
      : {};
  const phaseSlugs = Object.fromEntries(
    Object.entries(phaseRows).map(([phaseId, { slug }]) => [phaseId, slug]),
  );

  const proposalFormSchemaId = proposalForm
    ? await linkPhaseForm({
        processInstanceId: processInstance.id,
        processPhaseId: getRequiredPhaseRow(phaseRows, proposalForm.phaseId).id,
        name: 'Proposal form',
        schema: proposalForm.schema,
        type: ProcessPhaseFormSchemaType.PROPOSAL,
      })
    : null;

  if (reviewFormSchema) {
    await setInstanceRubricForms({
      instanceId: processInstance.id,
      reviewFormSchema,
    });
  }

  // 3. Grant the user access to the decision profile
  if (grantAdminAccess) {
    await grantDecisionProfileAccess({
      profileId: instanceProfile.id,
      authUserId,
      email,
      isAdmin: true,
    });
  }

  return {
    instance: processInstance,
    profileId: instanceProfile.id,
    slug: instanceSlug,
    name,
    phaseSlugs,
    proposalFormSchemaId,
  };
}

/**
 * Gives every phase row of the instance its own review form with this rubric,
 * the only place a rubric is read from. An instance without phase rows first
 * gets them from its current `instanceData.phases`.
 */
export async function setInstanceRubricForms({
  instanceId,
  reviewFormSchema,
}: {
  instanceId: string;
  reviewFormSchema: FormJsonSchema;
}): Promise<void> {
  const instance = await getDecisionInstance(instanceId);
  if (!(await hasPhaseRows(instanceId))) {
    await insertPhaseRows({
      processInstanceId: instanceId,
      phases: readBlobPhases(instance.instanceData),
    });
  }

  const rows = await db
    .select({ id: processPhases.id })
    .from(processPhases)
    .where(eq(processPhases.processInstanceId, instanceId));
  for (const { id } of rows) {
    await linkPhaseForm({
      processInstanceId: instanceId,
      processPhaseId: id,
      name: 'Rubric',
      schema: reviewFormSchema,
      type: ProcessPhaseFormSchemaType.REVIEW,
    });
  }
}

/** Creates a form row and links it to the phase row as its form of `type`. */
async function linkPhaseForm({
  processInstanceId,
  processPhaseId,
  name,
  schema,
  type,
}: {
  processInstanceId: string;
  processPhaseId: string;
  name: string;
  schema: FormJsonSchema | ProposalTemplateSchema;
  type: ProcessPhaseFormSchemaType;
}): Promise<string> {
  const [form] = await db
    .insert(formSchemas)
    .values({ processInstanceId, name, schema })
    .returning({ id: formSchemas.id });
  if (!form) {
    throw new Error(
      `Failed to create the ${type} form of phase row ${processPhaseId}`,
    );
  }
  await db.insert(processPhaseFormSchemas).values({
    processPhaseId,
    formSchemaId: form.id,
    type,
  });

  return form.id;
}

function getRequiredPhaseRow(
  phaseRows: Record<string, { id: string; slug: string }>,
  phaseId: string,
): { id: string; slug: string } {
  const row = phaseRows[phaseId];
  if (!row) {
    throw new Error(`The schema has no phase ${phaseId}`);
  }

  return row;
}

async function hasPhaseRows(processInstanceId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: processPhases.id })
    .from(processPhases)
    .where(eq(processPhases.processInstanceId, processInstanceId))
    .limit(1);
  return row !== undefined;
}

function readBlobPhases(
  instanceData: unknown,
): { phaseId: string; name: string }[] {
  const phases =
    typeof instanceData === 'object' &&
    instanceData !== null &&
    'phases' in instanceData &&
    Array.isArray(instanceData.phases)
      ? instanceData.phases
      : [];
  return phases.map((phase: unknown) => {
    if (
      typeof phase !== 'object' ||
      phase === null ||
      !('phaseId' in phase) ||
      typeof phase.phaseId !== 'string'
    ) {
      throw new Error('A blob phase has no phaseId');
    }
    const name =
      'name' in phase && typeof phase.name === 'string'
        ? phase.name
        : phase.phaseId;
    return { ...phase, phaseId: phase.phaseId, name };
  });
}

// Mirrors what reconcilePhases in @op/common writes for a phase it mints.
async function insertPhaseRows({
  processInstanceId,
  phases,
}: {
  processInstanceId: string;
  phases: { phaseId: string; name: string }[];
}): Promise<Record<string, { id: string; slug: string }>> {
  const rows: Record<string, { id: string; slug: string }> = {};
  for (const [sortOrder, { name, ...data }] of phases.entries()) {
    const [phaseProfile] = await db
      .insert(profiles)
      .values({
        name,
        slug: `test-phase-${randomUUID()}`,
        type: EntityType.PHASE,
      })
      .returning();

    if (!phaseProfile) {
      throw new Error(`Failed to create the profile of phase ${data.phaseId}`);
    }

    const [phaseRow] = await db
      .insert(processPhases)
      .values({
        processInstanceId,
        sortOrder,
        profileId: phaseProfile.id,
        data,
      })
      .returning({ id: processPhases.id });

    if (!phaseRow) {
      throw new Error(`Failed to create the row of phase ${data.phaseId}`);
    }
    rows[data.phaseId] = { id: phaseRow.id, slug: phaseProfile.slug };
  }

  return rows;
}

export interface GrantDecisionProfileAccessOptions {
  /** Profile ID to grant access to */
  profileId: string;
  /** Auth user ID */
  authUserId: string;
  /** User email */
  email: string | null;
  /** Whether to grant admin role (true) or member role (false) */
  isAdmin?: boolean;
}

/**
 * Grants a user access to a decision profile with the specified role.
 */
export async function grantDecisionProfileAccess(
  opts: GrantDecisionProfileAccessOptions,
): Promise<void> {
  const { profileId, authUserId, email, isAdmin = true } = opts;

  const [profileUser] = await db
    .insert(profileUsers)
    .values({
      profileId,
      authUserId,
      email,
    })
    .returning();

  if (profileUser) {
    await db.insert(profileUserToAccessRoles).values({
      profileUserId: profileUser.id,
      accessRoleId: isAdmin ? ROLES.ADMIN.id : ROLES.MEMBER.id,
    });
  }
}

export interface MakeDecisionPublicOptions {
  /** Decision (process instance) profile ID to open to the public. */
  profileId: string;
  /** Permission bits for the Public role (defaults to read + submit + vote). */
  permissionBits?: number;
}

/**
 * Grant the global "Public" role access on a decision profile via a per-profile
 * override, mirroring the production "make a process public" flow so anonymous
 * and no-session callers can read the decision.
 */
export async function makeDecisionPublic(
  opts: MakeDecisionPublicOptions,
): Promise<void> {
  const {
    profileId,
    permissionBits = PERMISSIONS.READ |
      DECISION_BITS.SUBMIT_PROPOSALS |
      DECISION_BITS.VOTE,
  } = opts;

  const [publicMember] = await db
    .insert(profileUsers)
    .values({ profileId, authUserId: GLOBAL_USER_PUBLIC })
    .returning();

  if (!publicMember) {
    throw new Error('Failed to create public profileUser');
  }

  await db.insert(profileUserToAccessRoles).values({
    profileUserId: publicMember.id,
    accessRoleId: ROLES.PUBLIC.id,
  });

  await db.insert(accessRolePermissionsOnAccessZones).values({
    accessRoleId: ROLES.PUBLIC.id,
    accessZoneId: ZONES.DECISIONS.id,
    permission: permissionBits,
    profileId,
  });
}

/**
 * Bit values duplicated from access-zones / @op/common so this package pulls in
 * no server-only deps at runtime: ACRUD bits 0–4 (DELETE 1, UPDATE 2, READ 4,
 * CREATE 8, ADMIN 16) plus the decision bits 5–9 (INVITE_MEMBERS 32, REVIEW 64,
 * SUBMIT_PROPOSALS 128, VOTE 256, DEVELOP_PROPOSALS 512).
 */
export const TEST_PERMISSION_BITS = {
  DELETE: 1,
  UPDATE: 2,
  READ: 4,
  CREATE: 8,
  ADMIN: 16,
  INVITE_MEMBERS: 32,
  REVIEW: 64,
  SUBMIT_PROPOSALS: 128,
  VOTE: 256,
  DEVELOP_PROPOSALS: 512,
} as const;

export interface GrantInstanceRoleOptions {
  instanceProfileId: string;
  authUserId: string;
  email: string;
  /** Role name, as it would appear in the process role editor. */
  roleName: string;
  /** Bitfield granted on the `decisions` zone — see `TEST_PERMISSION_BITS`. */
  decisionsPermission: number;
  /**
   * Bitfield granted on the `profile` zone (defaults to READ). Keep the ADMIN
   * bit out unless the role really is a profile admin: `getInstance` gives a
   * profile admin every admin capability whatever the decisions bitfield says.
   */
  profilePermission?: number;
}

/**
 * Grants a user a custom role on a decision instance profile, with explicit
 * `decisions` and `profile` zone bitfields. Creates the role on the fly and
 * inserts/reuses a profileUser row.
 *
 * Mirrors what `createDecisionRole` in @op/common writes, without importing it
 * (keeps this package free of server-only deps).
 */
export async function grantInstanceRole(
  opts: GrantInstanceRoleOptions,
): Promise<void> {
  const {
    instanceProfileId,
    authUserId,
    email,
    roleName,
    decisionsPermission,
    profilePermission = TEST_PERMISSION_BITS.READ,
  } = opts;

  const [decisionsZone, profileZone] = await Promise.all([
    db.query.accessZones.findFirst({ where: { name: 'decisions' } }),
    db.query.accessZones.findFirst({ where: { name: 'profile' } }),
  ]);

  if (!decisionsZone || !profileZone) {
    throw new Error(
      'Access zones not seeded (expected "decisions" and "profile")',
    );
  }

  const [role] = await db
    .insert(accessRoles)
    .values({ name: roleName, profileId: instanceProfileId })
    .returning();

  if (!role) {
    throw new Error(
      `Failed to create "${roleName}" role on ${instanceProfileId}`,
    );
  }

  await db.insert(accessRolePermissionsOnAccessZones).values([
    {
      accessRoleId: role.id,
      accessZoneId: decisionsZone.id,
      permission: decisionsPermission,
    },
    {
      accessRoleId: role.id,
      accessZoneId: profileZone.id,
      permission: profilePermission,
    },
  ]);

  // Reuse an existing profileUsers row (e.g. created by createInstanceMember)
  // or insert a fresh one. Either way, attach the new role to it.
  const existing = await db.query.profileUsers.findFirst({
    where: { profileId: instanceProfileId, authUserId },
    columns: { id: true },
  });

  let profileUserId: string;
  if (existing) {
    profileUserId = existing.id;
  } else {
    const [profileUser] = await db
      .insert(profileUsers)
      .values({ profileId: instanceProfileId, authUserId, email })
      .returning();
    if (!profileUser) {
      throw new Error(
        `Failed to create profileUser for ${email} on ${instanceProfileId}`,
      );
    }
    profileUserId = profileUser.id;
  }

  await db
    .insert(profileUserToAccessRoles)
    .values({ profileUserId, accessRoleId: role.id });
}

/**
 * Grants the user a custom "Reviewer" role on the instance profile with
 * READ + REVIEW on the decisions zone (plus the implicit profile READ).
 */
export async function grantInstanceReviewerRole(opts: {
  instanceProfileId: string;
  authUserId: string;
  email: string;
  roleName?: string;
}): Promise<void> {
  await grantInstanceRole({
    ...opts,
    roleName: opts.roleName ?? 'Reviewer',
    decisionsPermission:
      TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.REVIEW,
  });
}

/** Grants the user a "Submitter" role with READ + SUBMIT_PROPOSALS on the decisions zone. */
export async function grantInstanceSubmitterRole(opts: {
  instanceProfileId: string;
  authUserId: string;
  email: string;
  roleName?: string;
}): Promise<void> {
  await grantInstanceRole({
    ...opts,
    roleName: opts.roleName ?? 'Submitter',
    decisionsPermission:
      TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.SUBMIT_PROPOSALS,
  });
}

/** Grants the user a "Voter" role with READ + VOTE on the decisions zone. */
export async function grantInstanceVoterRole(opts: {
  instanceProfileId: string;
  authUserId: string;
  email: string;
  roleName?: string;
}): Promise<void> {
  await grantInstanceRole({
    ...opts,
    roleName: opts.roleName ?? 'Voter',
    decisionsPermission: TEST_PERMISSION_BITS.READ | TEST_PERMISSION_BITS.VOTE,
  });
}

/**
 * Grants the user a process-admin role that deliberately lacks the REVIEW
 * capability — the "admin who is not a reviewer" the single-list
 * "Proposals in review" surface is for.
 *
 * The decisions bitfield is everything *except* REVIEW, and the profile
 * bitfield is CRUD without ADMIN.
 */
export async function grantInstanceAdminWithoutReviewRole(opts: {
  instanceProfileId: string;
  authUserId: string;
  email: string;
  roleName?: string;
}): Promise<void> {
  const {
    ADMIN,
    CREATE,
    DELETE,
    DEVELOP_PROPOSALS,
    INVITE_MEMBERS,
    READ,
    SUBMIT_PROPOSALS,
    UPDATE,
    VOTE,
  } = TEST_PERMISSION_BITS;

  await grantInstanceRole({
    ...opts,
    roleName: opts.roleName ?? 'Admin (no review)',
    decisionsPermission:
      DELETE |
      UPDATE |
      READ |
      CREATE |
      ADMIN |
      INVITE_MEMBERS |
      SUBMIT_PROPOSALS |
      VOTE |
      DEVELOP_PROPOSALS,
    profilePermission: DELETE | UPDATE | READ | CREATE,
  });
}

/**
 * Grants the user a role that is an admin of the decision's profile but holds
 * no decisions ADMIN bit — what the process role editor writes with "Manage
 * Process" switched off. `resolveInstanceAccess` still reports this user as a
 * decision admin, so every surface that reads `access.admin` must agree.
 */
export async function grantInstanceProfileAdminRole(opts: {
  instanceProfileId: string;
  authUserId: string;
  email: string;
}): Promise<void> {
  const { ADMIN, CREATE, DELETE, READ, SUBMIT_PROPOSALS, UPDATE, VOTE } =
    TEST_PERMISSION_BITS;

  await grantInstanceRole({
    ...opts,
    roleName: 'Profile admin',
    decisionsPermission: READ | SUBMIT_PROPOSALS | VOTE,
    profilePermission: DELETE | UPDATE | READ | CREATE | ADMIN,
  });
}

export interface CreateInstanceMemberOptions {
  supabaseAdmin: SupabaseClient;
  /** Unique identifier appended to the generated email */
  testId: string;
  /**
   * Existing organization the new user will join. Omit to create a fresh
   * throwaway organization (useful for e2e tests that want a user entirely
   * outside the worker org).
   */
  organization?: { id: string };
  /** Decision instance profile to grant access on */
  instanceProfileId: string;
  /**
   * Role granted on the instance profile. Defaults to Member (READ on the
   * decisions zone) — the useful case for asserting that non-reviewer,
   * non-admin participants cannot see reviewer-scoped data.
   */
  isInstanceAdmin?: boolean;
  /**
   * Role within the *existing* organization. Ignored when `organization` is
   * omitted — the throwaway path creates the user as that org's admin.
   * Defaults to Member.
   */
  organizationRole?: 'Admin' | 'Member';
}

export interface CreateInstanceMemberResult {
  user: {
    authUserId: string;
    email: string;
    profileId: string;
    organizationUserId: string;
  };
  /** The organization the user belongs to (existing or freshly created). */
  organization: { id: string };
}

/**
 * Creates a user and grants them access on a decision instance profile.
 * If `organization` is supplied, the user is added there; otherwise a
 * fresh throwaway org is created with the user as its admin.
 *
 * Defaults to Member on the instance profile — the caller ends up with
 * READ on the decisions zone but no REVIEW / ADMIN.
 */
export async function createInstanceMember(
  opts: CreateInstanceMemberOptions,
): Promise<CreateInstanceMemberResult> {
  const {
    supabaseAdmin,
    testId,
    organization,
    instanceProfileId,
    isInstanceAdmin = false,
    organizationRole = 'Member',
  } = opts;

  if (organization) {
    const email = generateTestEmail(testId, organizationRole);
    const authUser = await createUser({ supabaseAdmin, email });

    const [userRecord] = await db
      .select()
      .from(users)
      .where(eq(users.authUserId, authUser.id));

    if (!userRecord?.profileId) {
      throw new Error(`Failed to find user record for ${email}`);
    }

    const orgUser = await addUserToOrganization({
      authUserId: authUser.id,
      organizationId: organization.id,
      email,
      role: organizationRole,
    });

    await grantDecisionProfileAccess({
      profileId: instanceProfileId,
      authUserId: authUser.id,
      email,
      isAdmin: isInstanceAdmin,
    });

    return {
      user: {
        authUserId: authUser.id,
        email,
        profileId: userRecord.profileId,
        organizationUserId: orgUser.id,
      },
      organization: { id: organization.id },
    };
  }

  const createdOrg = await createOrganization({
    testId,
    supabaseAdmin,
    users: { admin: 1, member: 0 },
  });

  await grantDecisionProfileAccess({
    profileId: instanceProfileId,
    authUserId: createdOrg.adminUser.authUserId,
    email: createdOrg.adminUser.email,
    isAdmin: isInstanceAdmin,
  });

  return {
    user: {
      authUserId: createdOrg.adminUser.authUserId,
      email: createdOrg.adminUser.email,
      profileId: createdOrg.adminUser.profileId,
      organizationUserId: createdOrg.adminUser.organizationUserId,
    },
    organization: { id: createdOrg.organization.id },
  };
}

/**
 * Gets the seeded Simple Voting template from the database.
 * This template is created by seed-test.ts and should always exist in test/e2e environments.
 */
export async function getSeededTemplate(): Promise<{
  id: string;
  name: string;
  processSchema: DecisionSchemaDefinition;
}> {
  const [template] = await db
    .select()
    .from(decisionProcesses)
    .where(eq(decisionProcesses.name, SEEDED_SIMPLE_VOTING_TEMPLATE_NAME));

  if (!template) {
    throw new Error(
      `Seeded template "${SEEDED_SIMPLE_VOTING_TEMPLATE_NAME}" not found. Make sure seed-test.ts has been run.`,
    );
  }

  return {
    id: template.id,
    name: template.name,
    processSchema: template.processSchema as DecisionSchemaDefinition,
  };
}

/**
 * Fetches a decision instance by ID from the database.
 * Returns the full instance record including instanceData.
 */
export async function getDecisionInstance(
  instanceId: string,
): Promise<typeof processInstances.$inferSelect> {
  const [instance] = await db
    .select()
    .from(processInstances)
    .where(eq(processInstances.id, instanceId));

  if (!instance) {
    throw new Error(`Decision instance "${instanceId}" not found`);
  }

  return instance;
}

export interface CreateProposalOptions {
  /** Process instance ID this proposal belongs to */
  processInstanceId: string;
  /** Profile ID of the user submitting the proposal */
  submittedByProfileId: string;
  /** Structured proposal data (title, description, collaborationDocId, etc.) */
  proposalData: {
    title: string;
    description?: string;
    collaborationDocId?: string;
    budget?: number | { amount: number; currency: string };
    category?: string | string[];
    /** Allow arbitrary extra fields for dynamic template properties (dropdowns, etc.) */
    [key: string]: unknown;
  };
  /** Proposal status (defaults to DRAFT to match production behavior) */
  status?: ProposalStatus;
  /**
   * Auth user ID of the proposal creator. When provided (along with email),
   * a profileUsers record is created on the proposal's profile — matching
   * production behavior where the creator gets proposal-level access.
   * Required for draft proposals to be visible in listProposals.
   */
  authUserId?: string;
  /** Email of the proposal creator (required when authUserId is provided) */
  email?: string;
  /** Form row the proposal is written under. Omit to read it under the instance template. */
  formSchemaId?: string;
}

export interface CreateProposalResult {
  id: string;
  profileId: string;
  processInstanceId: string;
  proposalData: Record<string, unknown>;
  status: string | null;
}

/**
 * Creates a proposal with its own profile via direct DB insert.
 * Mirrors the production code path in @op/common/createProposal as closely as possible:
 * - Generates a collaborationDocId if not provided
 * - Defaults to DRAFT status (matching production)
 *
 * NOTE: Cannot call @op/common directly because it lacks "type": "module"
 * in package.json, causing CJS/ESM interop failures under Playwright's Node runtime.
 */
export async function createProposal(
  opts: CreateProposalOptions,
): Promise<CreateProposalResult> {
  const {
    processInstanceId,
    submittedByProfileId,
    proposalData,
    status = ProposalStatus.DRAFT,
    authUserId,
    email,
    formSchemaId,
  } = opts;

  const proposalId = randomUUID();
  const proposalSlug = `proposal-${randomUUID()}`;

  // For legacy proposals with a description field, don't generate a collaborationDocId.
  // This mirrors pre-TipTap proposals that only had raw HTML in `description`.
  const storedProposalData = proposalData.description
    ? proposalData
    : {
        ...proposalData,
        collaborationDocId:
          proposalData.collaborationDocId ?? `proposal-${proposalId}`,
      };

  // Create a profile for the proposal (needed for social features: likes, comments)
  const [proposalProfile] = await db
    .insert(profiles)
    .values({
      name: proposalData.title,
      slug: proposalSlug,
      type: EntityType.PROPOSAL,
    })
    .returning();

  if (!proposalProfile) {
    throw new Error('Failed to create proposal profile');
  }

  // Grant the creator proposal-level access (mirrors production createProposal behavior).
  // This is required for draft proposals to be visible in listProposals, which filters
  // drafts by profileUsers on the proposal's profile.
  if (authUserId && email) {
    const [proposalProfileUser] = await db
      .insert(profileUsers)
      .values({
        profileId: proposalProfile.id,
        authUserId,
        email,
        isOwner: true,
      })
      .returning();

    if (proposalProfileUser) {
      await db.insert(profileUserToAccessRoles).values({
        profileUserId: proposalProfileUser.id,
        accessRoleId: ROLES.ADMIN.id,
      });
    }
  }

  const [draft] = await db
    .insert(proposals)
    .values({
      id: proposalId,
      processInstanceId,
      submittedByProfileId,
      profileId: proposalProfile.id,
      proposalData: storedProposalData,
      status: ProposalStatus.DRAFT,
      formSchemaId,
    })
    .returning();

  if (!draft) {
    throw new Error('Failed to create proposal');
  }

  const [proposal] =
    status === ProposalStatus.DRAFT
      ? [draft]
      : await db
          .update(proposals)
          .set({ status, shortCode: await claimShortCode(processInstanceId) })
          .where(eq(proposals.id, draft.id))
          .returning();

  if (!proposal) {
    throw new Error(`Failed to move proposal ${draft.id} to ${status}`);
  }

  return {
    id: proposal.id,
    profileId: proposalProfile.id,
    processInstanceId: proposal.processInstanceId,
    proposalData: proposal.proposalData as Record<string, unknown>,
    status: proposal.status,
  };
}

/** Records `profileId`'s like on a proposal, the row the like action writes. */
export async function likeProposal({
  profileId,
  proposalProfileId,
}: {
  profileId: string;
  proposalProfileId: string;
}): Promise<void> {
  await db.insert(profileRelationships).values({
    sourceProfileId: profileId,
    targetProfileId: proposalProfileId,
    relationshipType: ProfileRelationshipType.LIKES,
  });
}

/**
 * Attaches a custom form to a decision instance's profile. `x-phase` in the
 * schema picks the phase; without it the form applies to the initial phase.
 */
export async function createCustomForm({
  profileId,
  schema,
}: {
  profileId: string;
  schema: Record<string, unknown>;
}) {
  const [form] = await db
    .insert(customForms)
    .values({ profileId, name: 'Test Form', schema })
    .returning();

  if (!form) {
    throw new Error('Failed to create custom form');
  }

  return form;
}

export interface CreateDecisionPhoneNumberOptions {
  processInstanceId: string;
  phoneNumber: string;
  channel?: 'sms' | 'whatsapp';
}

export async function createDecisionPhoneNumber({
  processInstanceId,
  phoneNumber,
  channel = 'sms',
}: CreateDecisionPhoneNumberOptions) {
  const [number] = await db
    .insert(decisionPhoneNumbers)
    .values({ processInstanceId, phoneNumber, channel })
    .returning();

  if (!number) {
    throw new Error('Failed to create decision phone number');
  }

  return number;
}

export interface CreateDecisionBoundaryOptions {
  profileId: string;
  name: string;
  /** The proposal category this district tags; omit for an unlinked boundary. */
  taxonomyTermId?: string | null;
  /** GeoJSON polygon ring; defaults to the square from (-74, 40) to (-73, 41). */
  ring?: ReadonlyArray<readonly [number, number]>;
}

const DEFAULT_BOUNDARY_RING: ReadonlyArray<readonly [number, number]> = [
  [-74, 40],
  [-73, 40],
  [-73, 41],
  [-74, 41],
  [-74, 40],
];

export async function createDecisionBoundary({
  profileId,
  name,
  ring = DEFAULT_BOUNDARY_RING,
  taxonomyTermId = null,
}: CreateDecisionBoundaryOptions) {
  const geoJson = JSON.stringify({
    type: 'Polygon',
    coordinates: [ring.map(([lng, lat]) => [lng, lat])],
  });
  const [boundary] = await db
    .insert(decisionBoundaries)
    .values({
      profileId,
      name,
      taxonomyTermId,
      boundary: sql`ST_SetSRID(ST_Multi(ST_GeomFromGeoJSON(${geoJson})), 4326)`,
    })
    .returning({
      id: decisionBoundaries.id,
      name: decisionBoundaries.name,
      taxonomyTermId: decisionBoundaries.taxonomyTermId,
    });

  if (!boundary) {
    throw new Error('Failed to create decision boundary');
  }

  return boundary;
}

export async function claimShortCode(processInstanceId: string) {
  const [row] = await db
    .update(processInstances)
    .set({ nextShortCode: sql`${processInstances.nextShortCode} + 1` })
    .where(eq(processInstances.id, processInstanceId))
    .returning({ nextShortCode: processInstances.nextShortCode });

  if (!row) {
    throw new Error(`Process instance ${processInstanceId} not found`);
  }

  return row.nextShortCode - 1;
}
