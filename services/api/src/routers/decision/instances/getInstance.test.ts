import { TestDecisionsDataManager } from '@op/common/testing';
import { ROLES } from '@op/db/seedData/accessControl';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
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
  it('should return full access for a profile admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    // grantAccess: true uses isAdmin=true which assigns the Admin role (profile.ADMIN)
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getInstance({
      instanceId: instance.instance.id,
    });

    expect(result.access?.admin).toBe(true);
    expect(result.access?.submitProposals).toBe(true);
    expect(result.access?.vote).toBe(true);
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

  it('keeps an admin of the owning organisation an admin once the decision is public, and only them', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const otherOrgSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const [orgAdmin, otherOrgAdmin] = await Promise.all([
      testData.createMemberUser({
        organization: setup.organization,
        orgRoleId: ROLES.ADMIN.id,
      }),
      testData.createMemberUser({
        organization: otherOrgSetup.organization,
        orgRoleId: ROLES.ADMIN.id,
      }),
    ]);

    await testData.makeDecisionPublic(setup.instance.profileId);

    const instanceId = setup.instance.instance.id;
    const [orgAdminCaller, otherOrgAdminCaller, publicCaller] =
      await Promise.all([
        createAuthenticatedCaller(orgAdmin.email),
        createAuthenticatedCaller(otherOrgAdmin.email),
        createTestContextWithSession(null).then(createCaller),
      ]);

    const [orgAdminResult, otherOrgAdminResult, publicResult] =
      await Promise.all([
        orgAdminCaller.decision.getInstance({ instanceId }),
        otherOrgAdminCaller.decision.getInstance({ instanceId }),
        publicCaller.decision.getInstance({ instanceId }),
      ]);

    expect(orgAdminResult.access).toMatchObject({ admin: true, read: true });
    expect(otherOrgAdminResult.access).toMatchObject({
      admin: false,
      read: true,
    });
    expect(publicResult.access).toMatchObject({ admin: false, read: true });
  });

  it('gives a plain member of the owning organisation only what a read-only public decision offers', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const orgMember = await testData.createMemberUser({
      organization: setup.organization,
    });

    await testData.makeDecisionPublic(
      setup.instance.profileId,
      permission.READ,
    );

    const caller = await createAuthenticatedCaller(orgMember.email);
    const result = await caller.decision.getInstance({
      instanceId: setup.instance.instance.id,
    });

    expect(result.access).toMatchObject({
      admin: false,
      read: true,
      submitProposals: false,
      vote: false,
    });
  });

  it('keeps an admin of the owning organisation an admin of a decision that is not public', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const orgAdmin = await testData.createMemberUser({
      organization: setup.organization,
      orgRoleId: ROLES.ADMIN.id,
    });

    const caller = await createAuthenticatedCaller(orgAdmin.email);
    const result = await caller.decision.getInstance({
      instanceId: setup.instance.instance.id,
    });

    expect(result.access).toMatchObject({ admin: true, read: true });
  });

  it('gives a process member who also administers the owning organisation only their process role', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      orgRoleId: ROLES.ADMIN.id,
      instanceProfileIds: [setup.instance.profileId],
    });

    await testData.makeDecisionPublic(setup.instance.profileId);

    const caller = await createAuthenticatedCaller(member.email);
    const result = await caller.decision.getInstance({
      instanceId: setup.instance.instance.id,
    });

    expect(result.access).toMatchObject({
      admin: false,
      submitProposals: true,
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
