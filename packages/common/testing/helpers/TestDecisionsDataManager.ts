import { mockCollab } from '@op/collab/testing';
import { db } from '@op/db/client';
import type { ProcessStatus } from '@op/db/schema';
import {
  ProposalStatus,
  decisionProcesses,
  formSchemas,
  locations,
  processInstances,
  processPhases,
  profileUserToAccessRoles,
  profiles,
  proposals,
  users,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import type { User } from '@op/supabase/lib';
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import {
  type BudgetInput,
  type DecisionInstanceData,
  type DecisionSchemaDefinition as DecisionSchemaDefinitionStrict,
  type PhaseDefinition,
  type SelectionPipeline,
  createDecisionInstance,
  createDecisionRole,
  createInstanceDataFromTemplate,
  createOrganization as createOrganizationService,
  createProposal as createProposalService,
  type PhaseData,
  getInstancePhases,
  getTemplate,
  joinOrganization,
} from '../../src';
import { NETWORK_TEST_EMAIL_DOMAIN } from '../constants';
import {
  claimShortCode,
  grantDecisionProfileAccess,
  makeDecisionPublic as makeDecisionPublicShared,
  testMinimalSchema,
} from '../data/decision-data';
import { readProfileIdForAuthUser } from '../data/test-data';
import {
  createTestUser,
  deleteTestAuthUser,
  supabaseTestAdminClient,
} from '../supabase';
import { advanceInstancePhase } from './advanceInstancePhase';
import { emptyBlobPhases, syncPhaseRows } from './phaseRowFixtures';

// Fixture schemas are literals written straight to `process_schema` (jsonb), so
// this mirrors the looser shape the api decision encoders decode them into.
type TestSelectionPipelineBlock = {
  id: string;
  type: string;
  name?: string;
  sortBy?: Array<{ field: string; order?: 'asc' | 'desc' }>;
  count?: number | { variable: string };
  conditions?: unknown[];
};

type DecisionSchemaDefinition = Omit<
  DecisionSchemaDefinitionStrict,
  'phases' | 'proposalTemplate'
> & {
  phases: Array<
    Omit<PhaseDefinition, 'selectionPipeline'> & {
      selectionPipeline?:
        | SelectionPipeline
        | {
            version: string;
            blocks: TestSelectionPipelineBlock[];
          };
    }
  >;
  proposalTemplate?: Record<string, unknown>;
};

interface CreateDecisionSetupOptions {
  organizationName?: string;
  processName?: string;
  processDescription?: string;
  instanceCount?: number;
  grantAccess?: boolean;
  /** Status to assign to created instances. Defaults to DRAFT. */
  status?: ProcessStatus;
  /** JSON Schema to validate proposal data against on submit/update */
  proposalTemplate?: Record<string, unknown>;
  /** Custom process schema definition. Defaults to testMinimalSchema. */
  processSchema?: DecisionSchemaDefinition;
}

type CreatedProcessInstance = Omit<
  typeof processInstances.$inferSelect,
  'instanceData'
> & { instanceData: DecisionInstanceData };

interface CreatedInstance {
  instance: CreatedProcessInstance;
  profileId: string;
  slug: string;
}

type CreatedDecisionProcess = Pick<
  typeof decisionProcesses.$inferSelect,
  'id' | 'name' | 'description' | 'createdAt' | 'updatedAt'
> & { processSchema: DecisionSchemaDefinition };

interface DecisionSetupOutput {
  user: User;
  userEmail: string;
  organization: Record<string, unknown> & { id: string; profileId: string };
  process: CreatedDecisionProcess;
  instances: CreatedInstance[];
  /**
   * The first (and usually only) created instance, already narrowed.
   * Throws if no instance was created (i.e. `instanceCount` was 0), so
   * callers don't have to re-check `instances[0]` everywhere.
   */
  readonly instance: CreatedInstance;
}

interface MemberUserOutput {
  user: User;
  email: string;
  authUserId: string;
  profileId: string;
}

/**
 * Test Decisions Data Manager
 *
 * Provides a pattern for managing decision process test data lifecycle with automatic cleanup.
 * All test data creation methods automatically register cleanup handlers using vitest's onTestFinished.
 *
 * Uses service-layer calls from @op/common to set up fixtures without tRPC/session overhead.
 *
 * @example
 * ```ts
 * it('should do something', async ({ task, onTestFinished }) => {
 *   const testData = new TestDecisionsDataManager(task.id, onTestFinished);
 *
 *   // Automatically registers cleanup
 *   const { user, organization, process, instances } = await testData.createDecisionSetup({
 *     instanceCount: 3,
 *     grantAccess: true
 *   });
 *
 *   // Test logic here...
 *   // Cleanup happens automatically after test finishes
 * });
 * ```
 */
export class TestDecisionsDataManager {
  private testId: string;
  private cleanupRegistered = false;
  private onTestFinishedCallback: (fn: () => void | Promise<void>) => void;

  // Track exact IDs created by this test instance for precise cleanup
  private createdProfileIds: string[] = [];
  private createdAuthUserIds: string[] = [];

  constructor(
    testId: string,
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) {
    this.testId = testId;
    this.onTestFinishedCallback = onTestFinished;
  }

  /**
   * Resolves a Supabase auth user from an email without creating a session.
   */
  private async getAuthUserByEmail(email: string): Promise<User> {
    const [userRecord] = await db
      .select({ authUserId: users.authUserId })
      .from(users)
      .where(eq(users.email, email));

    if (!userRecord?.authUserId) {
      throw new Error(`Failed to find auth user for ${email}`);
    }

    if (!supabaseTestAdminClient) {
      throw new Error('Supabase admin test client not initialized');
    }

    const { data, error } =
      await supabaseTestAdminClient.auth.admin.getUserById(
        userRecord.authUserId,
      );

    if (error || !data.user) {
      throw new Error(`Failed to load auth user for ${email}`);
    }

    return data.user;
  }

  /**
   * Creates a complete decision process setup including:
   * - A test user
   * - An organization
   * - A decision process
   * - Optional process instances with profile access
   *
   * @param opts - Options for setup creation
   * @returns Complete decision setup with user, organization, process, and instances
   */
  async createDecisionSetup(
    opts?: CreateDecisionSetupOptions,
  ): Promise<DecisionSetupOutput> {
    this.ensureCleanupRegistered();

    const {
      organizationName = 'Test Organization',
      processName = 'Test Process',
      processDescription = 'A test decision process',
      instanceCount = 0,
      grantAccess = false,
      status,
      proposalTemplate,
      processSchema,
    } = opts || {};

    // 1. Create test user
    const userEmail = this.generateTestEmail();
    const authUser = await createTestUser(userEmail).then((res) => res.user);

    if (!authUser || !authUser.email) {
      throw new Error(`Failed to create auth user for ${userEmail}`);
    }

    this.createdAuthUserIds.push(authUser.id);

    const profileId = await readProfileIdForAuthUser(authUser.id);
    this.createdProfileIds.push(profileId);

    const user: User = {
      id: authUser.id,
      email: authUser.email,
      user_metadata: authUser.user_metadata,
      app_metadata: authUser.app_metadata,
      aud: authUser.aud,
    };

    // 2. Create organization via service
    const organization = await createOrganizationService({
      user,
      data: {
        name: this.generateUniqueName(organizationName),
        website: 'https://test.com',
        email: 'contact@test.com',
        orgType: 'nonprofit',
        bio: 'Organization for testing',
        mission: 'To test decision profiles',
        networkOrganization: false,
        isReceivingFunds: false,
        isOfferingFunds: false,
        acceptingApplications: false,
      },
    });

    // Get profileId from the created profile
    const orgProfileId = organization.profile?.id;
    if (!orgProfileId) {
      throw new Error('Organization profile ID not found in response');
    }
    this.createdProfileIds.push(orgProfileId);

    // 3. Create decision process via direct DB insert with the new schema format
    const newProcessSchema = {
      ...(processSchema ?? testMinimalSchema),
      name: processName,
      ...(proposalTemplate ? { proposalTemplate } : {}),
    };

    const [processRecord] = await db
      .insert(decisionProcesses)
      .values({
        name: this.generateUniqueName(processName),
        description: processDescription,
        processSchema: newProcessSchema,
        createdByProfileId: profileId,
      })
      .returning();

    if (!processRecord) {
      throw new Error('Failed to create decision process');
    }

    const process: CreatedDecisionProcess = {
      id: processRecord.id,
      name: processRecord.name,
      description: processRecord.description,
      createdAt: processRecord.createdAt,
      updatedAt: processRecord.updatedAt,
      processSchema: processRecord.processSchema as DecisionSchemaDefinition,
    };

    // 4. Create instances if requested
    const instances: CreatedInstance[] = [];
    for (let i = 0; i < instanceCount; i++) {
      const instance = await this.createInstanceForProcess({
        processId: process.id,
        user,
        name: `Instance ${i + 1}`,
        budget: 50000 * (i + 1),
        status,
      });

      instances.push(instance);

      if (grantAccess) {
        await this.grantProfileAccess(
          instance.profileId,
          authUser.id,
          userEmail,
        );
      }
    }

    return {
      user,
      userEmail,
      // Add profileId as a convenience property for tests
      organization: { ...organization, profileId: orgProfileId },
      process,
      instances,
      get instance() {
        const first = instances[0];
        if (!first) {
          throw new Error(
            'createDecisionSetup: no instance available (instanceCount was 0)',
          );
        }
        return first;
      },
    };
  }

  /**
   * Creates a process instance for an existing process using the decision service.
   */
  async createInstanceForProcess(
    this: TestDecisionsDataManager,
    {
      processId,
      process,
      user,
      name,
      budget = 50000,
      status,
    }: {
      processId?: string;
      process?: CreatedDecisionProcess;
      user?: User;
      name: string;
      budget?: number;
      status?: ProcessStatus;
    },
  ): Promise<CreatedInstance> {
    this.ensureCleanupRegistered();

    if (!user?.email) {
      throw new Error('User with email must be provided');
    }

    const resolvedProcessId = processId ?? process?.id;
    if (!resolvedProcessId) {
      throw new Error('Either processId or process must be provided');
    }

    const [dbUser] = await db
      .select({
        currentProfileId: users.currentProfileId,
        profileId: users.profileId,
      })
      .from(users)
      .where(eq(users.authUserId, user.id));

    const ownerProfileId = dbUser?.currentProfileId ?? dbUser?.profileId;
    if (!ownerProfileId) {
      throw new Error(`Failed to resolve owner profile for ${user.email}`);
    }

    const template = await getTemplate(resolvedProcessId);
    const instanceData = createInstanceDataFromTemplate({
      template,
      phaseOverrides: [
        {
          phaseId: 'initial',
          startDate: new Date().toISOString(),
          endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        },
        {
          phaseId: 'final',
          startDate: new Date(
            Date.now() + 7 * 24 * 60 * 60 * 1000,
          ).toISOString(),
          endDate: new Date(
            Date.now() + 14 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        },
      ],
    });

    const profile = await createDecisionInstance({
      processId: resolvedProcessId,
      instanceData,
      name: this.generateUniqueName(name),
      description: `Test instance ${name}`,
      ownerProfileId,
      stewardProfileId: ownerProfileId,
      creatorAuthUserId: user.id,
      creatorEmail: user.email,
      status,
    });

    const profileId = profile.id;
    const processInstance = profile.processInstance;
    if (!processInstance) {
      throw new Error('Failed to load created process instance');
    }

    this.createdProfileIds.push(profileId);

    // Update budget if needed (instanceData may not include budget from template)
    if (budget) {
      const instanceRecord = await db.query.processInstances.findFirst({
        where: { id: processInstance.id },
      });
      if (instanceRecord) {
        const instanceData = instanceRecord.instanceData as Record<
          string,
          unknown
        >;
        await db
          .update(processInstances)
          .set({
            instanceData: {
              ...instanceData,
              budget,
              hideBudget: false,
            },
          })
          .where(eq(processInstances.id, processInstance.id));
      }
    }

    return {
      instance: { ...processInstance, instanceData },
      profileId,
      slug: profile.slug,
    };
  }

  /**
   * Grants profile access to a user
   * @param profileId - The profile to grant access to
   * @param authUserId - The auth user ID
   * @param email - The user's email
   * @param isAdmin - If true, assigns Admin role; if false, assigns Member role
   */
  async grantProfileAccess(
    profileId: string,
    authUserId: string,
    email: string,
    isAdmin = true,
  ): Promise<void> {
    await grantDecisionProfileAccess({
      profileId,
      authUserId,
      email,
      isAdmin,
    });
  }

  /**
   * Assigns an access role to a user on a specific decision profile.
   */
  async assignRole(
    authUserId: string,
    profileId: string,
    roleId: string,
  ): Promise<void> {
    const profileUser = await db.query.profileUsers.findFirst({
      where: {
        authUserId,
        profileId,
      },
    });

    if (!profileUser) {
      throw new Error(
        `No profileUser found for authUserId=${authUserId} on profile=${profileId}`,
      );
    }

    await db.insert(profileUserToAccessRoles).values({
      profileUserId: profileUser.id,
      accessRoleId: roleId,
    });
  }

  /**
   * Gives a user REVIEW on a decision through a role of its own. The default
   * Admin role holds no phase actions, so an admin reviews only this way.
   */
  async grantReview({
    authUserId,
    profileId,
  }: {
    authUserId: string;
    profileId: string;
  }): Promise<void> {
    const role = await createDecisionRole({
      name: `Reviewer ${randomUUID()}`,
      profileId,
      permissions: {
        decisions: {
          type: 'decision',
          value: {
            create: false,
            read: true,
            update: false,
            delete: false,
            admin: false,
            inviteMembers: false,
            review: true,
            submitProposals: false,
            vote: false,
            developProposals: false,
          },
        },
      },
    });
    await this.assignRole(authUserId, profileId, role.id);
  }

  /**
   * Opens a decision profile to public (no-JWT) visitors via the shared
   * {@link makeDecisionPublicShared} helper, registering the profile for cleanup
   * so the membership + permission override are torn down with it.
   */
  async makeDecisionPublic(
    profileId: string,
    permissionBits?: number,
  ): Promise<void> {
    this.ensureCleanupRegistered();
    await makeDecisionPublicShared({ profileId, permissionBits });
  }

  /**
   * Tracks a profile ID for cleanup. Use this when creating profiles
   * outside of the standard TestDecisionsDataManager methods.
   */
  trackProfileForCleanup(profileId: string): void {
    this.ensureCleanupRegistered();
    this.createdProfileIds.push(profileId);
  }

  /**
   * Tracks an auth user ID for cleanup. Use this when creating auth users
   * outside of the standard TestDecisionsDataManager methods (e.g. via a
   * `../data` helper).
   */
  trackAuthUserForCleanup(authUserId: string): void {
    this.ensureCleanupRegistered();
    this.createdAuthUserIds.push(authUserId);
  }

  /**
   * Creates a member user (non-admin) for an organization with proper setup.
   * This creates:
   * - An auth user via Supabase
   * - Waits for trigger to create user record and profile
   * - Adds them to the organization with Member role
   * - Optionally grants access to instance profiles
   */
  async createMemberUser({
    organization,
    instanceProfileIds = [],
    roleIds = {},
    orgRoleId = ROLES.MEMBER.id,
  }: {
    organization: { id: string };
    instanceProfileIds?: string[];
    /** Map of profileId → roleId to assign after granting profile access. */
    roleIds?: Record<string, string>;
    /** Org-level role to assign on join. Defaults to MEMBER. */
    orgRoleId?: string;
  }): Promise<MemberUserOutput> {
    this.ensureCleanupRegistered();

    const email = this.generateTestEmail();

    // Create auth user via Supabase - triggers DB user and profile creation
    const authUser = await createTestUser(email).then((res) => res.user);

    if (!authUser || !authUser.email) {
      throw new Error(`Failed to create auth user for ${email}`);
    }

    this.createdAuthUserIds.push(authUser.id);

    // Get the user record that was created by the trigger
    const [userRecord] = await db
      .select()
      .from(users)
      .where(eq(users.authUserId, authUser.id));

    if (!userRecord) {
      throw new Error(`Failed to find user record for ${email}`);
    }

    // Track the profile ID that was created by the trigger for cleanup
    if (userRecord.profileId) {
      this.createdProfileIds.push(userRecord.profileId);
    }

    const orgRecord = await db.query.organizations.findFirst({
      where: { id: organization.id },
    });

    if (!orgRecord) {
      throw new Error(`Failed to find organization ${organization.id}`);
    }

    const orgUser = await joinOrganization({
      user: userRecord,
      organization: orgRecord,
      roleId: orgRoleId,
    });

    if (!orgUser) {
      throw new Error(`Failed to create organization user for ${email}`);
    }

    // Grant access to instance profiles if provided (member role, not admin)
    for (const profileId of instanceProfileIds) {
      await this.grantProfileAccess(profileId, authUser.id, email, false);
    }

    // Assign additional roles on specific profiles
    for (const [profileId, roleId] of Object.entries(roleIds)) {
      await this.assignRole(authUser.id, profileId, roleId);
    }

    const user: User = {
      id: authUser.id,
      email: authUser.email,
      user_metadata: authUser.user_metadata,
      app_metadata: authUser.app_metadata,
      aud: authUser.aud,
    };

    return {
      user,
      email,
      authUserId: authUser.id,
      profileId: userRecord.profileId!,
    };
  }

  /**
   * Creates a proposal via the decision service and tracks its profile for cleanup.
   * If `description` is provided, removes `collaborationDocId` to simulate legacy proposals.
   *
   * Set `seedCollabDoc` to register an empty TipTap document for the proposal's
   * generated `collaborationDocId`. Single-proposal reads (e.g. getProposal)
   * propagate TipTap fetch failures, so tests that aren't exercising the
   * doc-unavailable path should seed a fetchable doc — mirroring production,
   * where a proposal's collaboration document always exists.
   *
   * Set `formSchemaId` to write the row under that form whatever its phase
   * sets.
   */
  async createProposal({
    userEmail,
    processInstanceId,
    proposalData,
    status,
    createdAt,
    seedCollabDoc = false,
    formSchemaId,
  }: {
    userEmail: string;
    processInstanceId: string;
    proposalData: {
      title: string;
      description?: string;
      collaborationDocId?: string;
      budget?: BudgetInput;
      /** Custom template fields, such as a numeric cost. */
      [key: string]: unknown;
    };
    status?: ProposalStatus;
    createdAt?: Date;
    seedCollabDoc?: boolean;
    formSchemaId?: string;
  }) {
    this.ensureCleanupRegistered();

    const user = await this.getAuthUserByEmail(userEmail);
    const proposal = await createProposalService({
      data: {
        processInstanceId,
        proposalData,
      },
      user,
    });

    // Track the proposal's profile for cleanup
    if (proposal.profileId) {
      this.createdProfileIds.push(proposal.profileId);
    }

    const nonDefaultStatus =
      status && status !== ProposalStatus.DRAFT ? status : undefined;

    // Simulate legacy proposal by removing collaborationDocId when description is provided
    const legacyProposalData = proposalData.description
      ? (() => {
          const { collaborationDocId: _, ...rest } =
            proposal.proposalData as Record<string, unknown>;
          return { ...rest, ...proposalData };
        })()
      : undefined;

    // Register a fetchable (empty) doc so reads that propagate TipTap failures
    // resolve. Legacy proposals have no collaborationDocId, so nothing to seed.
    if (seedCollabDoc && !legacyProposalData) {
      const { collaborationDocId } = proposal.proposalData as {
        collaborationDocId?: string;
      };
      if (collaborationDocId) {
        mockCollab.setDocResponse(collaborationDocId, {
          type: 'doc',
          content: [],
        });
      }
    }

    if (nonDefaultStatus || legacyProposalData || createdAt || formSchemaId) {
      const shortCode = nonDefaultStatus
        ? await claimShortCode(processInstanceId)
        : undefined;
      await db
        .update(proposals)
        .set({
          ...(nonDefaultStatus ? { status: nonDefaultStatus, shortCode } : {}),
          ...(createdAt ? { createdAt: createdAt.toISOString() } : {}),
          ...(legacyProposalData ? { proposalData: legacyProposalData } : {}),
          ...(formSchemaId ? { formSchemaId } : {}),
        })
        .where(eq(proposals.id, proposal.id));
      return {
        ...proposal,
        ...(nonDefaultStatus ? { status: nonDefaultStatus, shortCode } : {}),
        ...(createdAt ? { createdAt: createdAt.toISOString() } : {}),
        ...(legacyProposalData ? { proposalData: legacyProposalData } : {}),
        ...(formSchemaId ? { formSchemaId } : {}),
      };
    }

    return proposal;
  }

  /**
   * Inserts a `decision_form_schemas` row, which has no service write path.
   * Deleting the instance in cleanup cascades to it.
   */
  async createFormSchema({
    processInstanceId,
    name,
    schema,
  }: {
    processInstanceId: string;
    name: string;
    schema: Record<string, unknown>;
  }) {
    const [row] = await db
      .insert(formSchemas)
      .values({ processInstanceId, name, schema })
      .returning();
    if (!row) {
      throw new Error('Form schema insert returned no row');
    }
    return row;
  }

  /**
   * Sets the `formSchemaId` of `phaseId`, as the setup script does.
   */
  async setPhaseFormSchemaId({
    instanceId,
    phaseId,
    formSchemaId,
  }: {
    instanceId: string;
    phaseId: string;
    formSchemaId: string;
  }): Promise<void> {
    const instance = await db.query.processInstances.findFirst({
      where: { id: instanceId },
      columns: { instanceData: true },
    });
    const phases = getInstancePhases(instance?.instanceData);
    if (!phases.some((phase) => phase.phaseId === phaseId)) {
      throw new Error(`Phase ${phaseId} is not on instance ${instanceId}`);
    }
    const updated = phases.map((phase) =>
      phase.phaseId === phaseId ? { ...phase, formSchemaId } : phase,
    );
    await db
      .update(processInstances)
      .set({
        instanceData: sql`jsonb_set(${processInstances.instanceData}, '{phases}', ${JSON.stringify(updated)}::jsonb)`,
      })
      .where(eq(processInstances.id, instanceId));
    await syncPhaseRows(instanceId, updated);
  }

  /**
   * Advances a process instance from one phase to the next, running any
   * selectionPipeline configured on the departing phase.
   */
  async advancePhase(opts: {
    instanceId: string;
    fromPhaseId: string;
    toPhaseId: string;
  }) {
    return advanceInstancePhase(opts);
  }

  // TODO: remove the phase-row fixtures below when instanceData.phases is dropped.
  async removePhaseRows(
    instanceId: string,
    { exceptRowId }: { exceptRowId?: string } = {},
  ): Promise<void> {
    await db.delete(profiles).where(
      inArray(
        profiles.id,
        db
          .select({ id: processPhases.profileId })
          .from(processPhases)
          .where(
            and(
              eq(processPhases.processInstanceId, instanceId),
              exceptRowId === undefined
                ? undefined
                : ne(processPhases.id, exceptRowId),
            ),
          ),
      ),
    );
  }

  async leaveOnlyPhaseRows(
    instanceId: string,
    rowData: PhaseData = {},
  ): Promise<void> {
    await db
      .update(processPhases)
      .set({
        data: sql`${processPhases.data} || ${JSON.stringify(rowData)}::jsonb`,
      })
      .where(eq(processPhases.processInstanceId, instanceId));
    await this.renamePhaseRows(instanceId);
    await emptyBlobPhases(instanceId);
  }

  // Names each row `Row <phaseId>` so a read shows whether it came from the rows or the blob.
  async renamePhaseRows(instanceId: string): Promise<void> {
    await db
      .update(profiles)
      .set({ name: sql`'Row ' || (${processPhases.data} ->> 'phaseId')` })
      .from(processPhases)
      .where(
        sql`${profiles.id} = ${processPhases.profileId} AND ${processPhases.processInstanceId} = ${instanceId}`,
      );
  }

  /**
   * Generates a unique test email for this test
   */
  private generateTestEmail(): string {
    const randomSuffix = randomUUID();
    return `${this.testId}-${randomSuffix}@${NETWORK_TEST_EMAIL_DOMAIN}`;
  }

  /**
   * Generates a unique name with UUID first to avoid truncation issues with slug generation
   */
  private generateUniqueName(baseName: string): string {
    return `${randomUUID()}-${baseName}-${this.testId}`;
  }

  /**
   * Registers the cleanup handler for this test.
   * This is called automatically by test data creation methods.
   * Ensures cleanup is only registered once per test.
   */
  private ensureCleanupRegistered(): void {
    if (this.cleanupRegistered) {
      return;
    }

    this.onTestFinishedCallback(async () => {
      await this.cleanup();
    });

    this.cleanupRegistered = true;
  }

  /**
   * Cleans up test data by deleting profiles, users, and auth users created for this test.
   * Uses exact IDs tracked during creation to avoid race conditions with concurrent tests.
   * Relies on database cascade deletes to automatically clean up related records.
   */
  async cleanup(): Promise<void> {
    if (!supabaseTestAdminClient) {
      throw new Error('Supabase admin test client not initialized');
    }

    // 1. Delete profiles by exact IDs
    // This will cascade to organizations, processes, instances, etc.
    // Filter out any undefined/null values that might have been accidentally added
    const validProfileIds = this.createdProfileIds.filter(
      (id): id is string => typeof id === 'string' && id.length > 0,
    );
    if (validProfileIds.length > 0) {
      await db.delete(locations).where(
        inArray(
          locations.placeId,
          validProfileIds.map((id) => `proposal-location:${id}`),
        ),
      );
      // An instance's phase profiles outlive it unless deleted with it.
      await db
        .delete(profiles)
        .where(
          or(
            inArray(profiles.id, validProfileIds),
            inArray(
              profiles.id,
              db
                .select({ id: processPhases.profileId })
                .from(processPhases)
                .innerJoin(
                  processInstances,
                  eq(processInstances.id, processPhases.processInstanceId),
                )
                .where(inArray(processInstances.profileId, validProfileIds)),
            ),
          ),
        );
    }

    // 2. Delete users table rows by auth user IDs
    // This must happen before deleting auth users since users.authUserId references auth.users
    if (this.createdAuthUserIds.length > 0) {
      await db
        .delete(users)
        .where(inArray(users.authUserId, this.createdAuthUserIds));
    }

    // 3. Delete auth users by exact IDs
    if (this.createdAuthUserIds.length > 0) {
      const deleteResults = await Promise.allSettled(
        this.createdAuthUserIds.map((userId) => deleteTestAuthUser(userId)),
      );

      const failures = deleteResults.filter((r) => r.status === 'rejected');
      if (failures.length > 0) {
        console.warn(
          `Failed to delete ${failures.length}/${this.createdAuthUserIds.length} auth users`,
        );
      }
    }
  }
}
