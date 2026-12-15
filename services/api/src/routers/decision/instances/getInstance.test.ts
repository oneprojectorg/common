import { TestDecisionsDataManager } from '@op/common/testing';
import { grantInstanceProfileAdminRole } from '@op/common/testing/data';
import { ProcessStatus } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
import { setupInviteePhase } from '../../../test/helpers/phaseInviteeTestUtils';
import { createWizardDraft } from '../../../test/helpers/wizardDraftTestUtils';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';

const createCaller = createCallerFactory(appRouter);

async function createAuthenticatedCaller(email: string) {
  const { session } = await createIsolatedSession(email);
  return createCaller(await createTestContextWithSession(session));
}

describe.concurrent('getInstance', () => {
  it.for([
    { preset: 'submissions', action: 'submitProposals' },
    { preset: 'review', action: 'review' },
    { preset: 'voting', action: 'vote' },
    { preset: 'develop', action: 'developProposals' },
  ] as const)(
    'gives a profile admin the $action action of the current phase only once they are added to it',
    async ({ preset, action }, { task, onTestFinished }) => {
      const { phase, adminCaller, adminEmail } = await setupInviteePhase(
        task,
        onTestFinished,
        preset,
      );
      const loadAccess = async () =>
        (
          await adminCaller.decision.getInstance({
            instanceId: phase.processInstanceId,
          })
        ).access;

      expect(await loadAccess()).toMatchObject({
        admin: true,
        inviteMembers: true,
        submitProposals: false,
        vote: false,
        review: false,
        developProposals: false,
      });

      await adminCaller.decision.addPhaseInvitee({
        phaseId: phase.id,
        email: adminEmail,
      });

      expect(await loadAccess()).toMatchObject({ admin: true, [action]: true });
    },
  );

  it('gives a profile admin the admin capabilities and keeps the actions their role holds', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
    });
    // The role holds READ + SUBMIT_PROPOSALS + VOTE on decisions, no ADMIN.
    await grantInstanceProfileAdminRole({
      instanceProfileId: setup.instance.profileId,
      authUserId: member.authUserId,
      email: member.email,
    });

    const caller = await createAuthenticatedCaller(member.email);
    const result = await caller.decision.getInstance({
      instanceId: setup.instance.instance.id,
    });

    expect(result.access).toEqual({
      create: true,
      read: true,
      update: true,
      delete: true,
      admin: true,
      inviteMembers: true,
      submitProposals: true,
      vote: true,
      review: false,
      developProposals: false,
    });
  });

  it('should return limited access for a member (non-admin) user', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const instance = setup.instance;

    // Member role has decisions.SUBMIT_PROPOSALS and decisions.VOTE but not admin
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const caller = await createAuthenticatedCaller(member.email);
    const result = await caller.decision.getInstance({
      instanceId: instance.instance.id,
    });

    expect(result.access?.admin).toBe(false);
    expect(result.access?.submitProposals).toBe(true);
    expect(result.access?.vote).toBe(true);
  });

  it('should grant submit access to a no-JWT visitor on a public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Make the decision public per the runbook: GLOBAL_USER_PUBLIC holds a
    // Public role with a profile-scoped decisions READ+SUBMIT+VOTE override.
    await testData.makeDecisionPublic(instance.profileId);

    // No-JWT caller — substituted to GLOBAL_USER_PUBLIC by the access layer.
    const publicCaller = createCaller(await createTestContextWithSession(null));
    const result = await publicCaller.decision.getInstance({
      instanceId: instance.instance.id,
    });

    // The access object reflects the public role's grant — this is what gates
    // anonymous sign-in in useCreateProposal.
    expect(result.access).toMatchObject({
      submitProposals: true,
      vote: true,
      admin: false,
    });
  });

  it('should deny a no-JWT visitor on a non-public decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // No make-public grant: GLOBAL_USER_PUBLIC has no access to this profile,
    // so a no-JWT visitor is denied (no submit access is ever surfaced).
    const publicCaller = createCaller(await createTestContextWithSession(null));

    await expect(
      publicCaller.decision.getInstance({
        instanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError', statusCode: 403 },
    });
  });

  it('should return NOT_FOUND for a non-existent instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getInstance({
        instanceId: '00000000-0000-4000-8000-000000000000',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('keeps the org-level access of an org admin with no role on an Open process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const openProcess = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Open Process',
      status: ProcessStatus.PUBLISHED,
    });
    const orgAdmin = await testData.createMemberUser({
      organization: setup.organization,
      orgRoleId: ROLES.ADMIN.id,
    });

    const caller = await createAuthenticatedCaller(orgAdmin.email);
    const result = await caller.decision.getInstance({
      instanceId: openProcess.instance.id,
    });

    expect(result.access).toMatchObject({
      read: true,
      update: true,
      admin: true,
    });
  });

  it('keeps the org-level actions of an org member with no role on an Open process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 0 });
    const openProcess = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Open Process',
      status: ProcessStatus.PUBLISHED,
    });
    const orgMember = await testData.createMemberUser({
      organization: setup.organization,
    });

    const caller = await createAuthenticatedCaller(orgMember.email);
    const result = await caller.decision.getInstance({
      instanceId: openProcess.instance.id,
    });

    expect(result.access).toMatchObject({
      read: true,
      submitProposals: true,
      vote: true,
      admin: false,
    });
  });

  it('gives a user outside the org view-only access to an Open process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const [setup, outsiderSetup] = await Promise.all([
      testData.createDecisionSetup({ instanceCount: 0 }),
      testData.createDecisionSetup({ instanceCount: 0 }),
    ]);
    const openProcess = await testData.createInstanceForProcess({
      process: setup.process,
      user: setup.user,
      name: 'Open Process',
      status: ProcessStatus.PUBLISHED,
    });

    const caller = await createAuthenticatedCaller(outsiderSetup.userEmail);
    const result = await caller.decision.getInstance({
      instanceId: openProcess.instance.id,
    });

    expect(result.access).toMatchObject({
      read: true,
      admin: false,
      update: false,
      submitProposals: false,
      vote: false,
    });
  });

  it('should return FORBIDDEN for a user with no access to the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
    });

    const instance = setup.instance;

    // Create a user in a completely separate org — org-level fallback would grant READ
    // to members of the same org, so we must use a different org to test true unauthorized access
    const separateOrgSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });
    const outsider = await testData.createMemberUser({
      organization: separateOrgSetup.organization,
      instanceProfileIds: [],
    });

    const outsiderCaller = await createAuthenticatedCaller(outsider.email);

    await expect(
      outsiderCaller.decision.getInstance({
        instanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('returns a wizard-created instance that has no process', async ({
    task,
    onTestFinished,
  }) => {
    const { created, caller } = await createWizardDraft(task, onTestFinished);

    const result = await caller.decision.getInstance({
      instanceId: created.processInstance.id,
    });

    expect(result.process).toBeNull();
  });
});

describeDecisionAccessTierGating('getInstance', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getInstance({ instanceId: instance.instance.id }),
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getInstance({ instanceId: instance.instance.id }),
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'admits user-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getInstance({ instanceId: instance.instance.id }),
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getInstance({ instanceId: instance.instance.id }),
      );
    },
  ),
});

describeDecisionAccessTierGating('getLegacyInstance', {
  noJwtNonPublic: accessTierGatingCell(
    'rejects no-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.noJwt();

      await expectFailsAccessTierGate(
        caller.decision.getLegacyInstance({ instanceId: instance.instance.id }),
        'none',
      );
    },
  ),

  anonJwtNonPublic: accessTierGatingCell(
    'rejects anon-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.anonJwt();

      await expectFailsAccessTierGate(
        caller.decision.getLegacyInstance({ instanceId: instance.instance.id }),
        'anon',
      );
    },
  ),

  userJwtNonPublic: accessTierGatingCell(
    'rejects user-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.userJwt();

      await expectFailsAccessTierGate(
        caller.decision.getLegacyInstance({ instanceId: instance.instance.id }),
        'user',
      );
    },
  ),

  networkJwtNonPublic: accessTierGatingCell(
    'admits network-JWT caller on non-public instance',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const instance = setup.instance;

      const caller = await callers.networkJwt(setup.userEmail);

      // getLegacyInstance is @deprecated and its legacy output encoder only
      // accepts the pre-v2 processSchema shape. createDecisionSetup builds
      // v2 schemas, so output validation fails — but the call passes the
      // gate, which is what this matrix asserts.
      let caught: unknown;
      try {
        await caller.decision.getLegacyInstance({
          instanceId: instance.instance.id,
        });
      } catch (err) {
        caught = err;
      }
      expect((caught as { cause?: { name?: string } })?.cause?.name).not.toBe(
        'UnauthorizedError',
      );
    },
  ),
});
