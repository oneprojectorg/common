import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { ProcessStatus } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  attachFormSchema,
  entrySchema,
  insertFormSchema,
  instanceTemplate,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating/decision';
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

describe.concurrent('deleteDecision', () => {
  it('should delete a decision as the owner', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await caller.decision.deleteDecision({
      instanceId: instance.instance.id,
    });

    // Verify the instance is gone from DB
    const deletedInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(deletedInstance).toBeUndefined();

    // Verify the profile is also gone (cascade)
    const deletedProfile = await db.query.profiles.findFirst({
      where: { id: instance.profileId },
    });
    expect(deletedProfile).toBeUndefined();
  });

  it("should delete the decision's phase profiles and no others", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const [setup, otherSetup] = await Promise.all([
      testData.createDecisionSetup({ instanceCount: 1, grantAccess: true }),
      testData.createDecisionSetup({ instanceCount: 1, grantAccess: true }),
    ]);
    const [caller, otherCaller] = await Promise.all([
      createAuthenticatedCaller(setup.userEmail),
      createAuthenticatedCaller(otherSetup.userEmail),
    ]);

    const phaseInput = {
      name: 'Review',
      sortOrder: 0,
    };
    const [phase, otherPhase] = await Promise.all([
      caller.decision.createPhase({
        instanceId: setup.instance.instance.id,
        ...phaseInput,
      }),
      otherCaller.decision.createPhase({
        instanceId: otherSetup.instance.instance.id,
        ...phaseInput,
      }),
    ]);

    await caller.decision.deleteDecision({
      instanceId: setup.instance.instance.id,
    });

    const [phaseProfile, otherPhaseProfile] = await Promise.all([
      db.query.profiles.findFirst({ where: { id: phase.profileId } }),
      db.query.profiles.findFirst({ where: { id: otherPhase.profileId } }),
    ]);
    expect(phaseProfile).toBeUndefined();
    expect(otherPhaseProfile).toBeDefined();
  });

  it('should allow a non-owner admin to delete a decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a second user and grant them admin access on the instance profile
    const adminUser = await testData.createMemberUser({
      organization: setup.organization,
    });

    await testData.grantProfileAccess(
      instance.profileId,
      adminUser.authUserId,
      adminUser.email,
      true,
    );

    const adminCaller = await createAuthenticatedCaller(adminUser.email);

    await adminCaller.decision.deleteDecision({
      instanceId: instance.instance.id,
    });

    // Verify the instance is gone from DB
    const deletedInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(deletedInstance).toBeUndefined();
  });

  it('should not allow a non-admin member to delete a decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a member user (non-admin) with access to the instance
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });

    const memberCaller = await createAuthenticatedCaller(memberUser.email);

    await expect(
      memberCaller.decision.deleteDecision({
        instanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });

    // Verify the instance still exists
    const existingInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(existingInstance).toBeDefined();
  });

  it('should not allow a user without any access to delete a decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Create a completely separate user with no access
    const otherSetup = await testData.createDecisionSetup({
      instanceCount: 0,
      grantAccess: false,
    });

    const otherCaller = await createAuthenticatedCaller(otherSetup.userEmail);

    await expect(
      otherCaller.decision.deleteDecision({
        instanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('should return not found for non-existent instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 0,
      grantAccess: true,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.deleteDecision({
        instanceId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toThrow(/not found/i);
  });

  it.for([
    ProcessStatus.PUBLISHED,
    ProcessStatus.COMPLETED,
    ProcessStatus.CANCELLED,
  ])(
    'should refuse to delete a %s decision and keep it',
    async (status, { task, onTestFinished }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);

      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
        status,
      });

      const caller = await createAuthenticatedCaller(setup.userEmail);

      await expect(
        caller.decision.deleteDecision({
          instanceId: setup.instance.instance.id,
        }),
      ).rejects.toMatchObject({
        cause: { name: 'ConflictError', statusCode: 409 },
      });

      const kept = await db.query.processInstances.findFirst({
        where: { id: setup.instance.instance.id },
      });
      expect(kept?.status).toBe(status);
      const keptProfile = await db.query.profiles.findFirst({
        where: { id: setup.instance.profileId },
      });
      expect(keptProfile).toBeDefined();
    },
  );

  it('should refuse a non-admin member on a launched decision as unauthorized, not as a conflict', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      status: ProcessStatus.PUBLISHED,
    });

    const instance = setup.instance;
    const memberUser = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [instance.profileId],
    });
    const memberCaller = await createAuthenticatedCaller(memberUser.email);

    await expect(
      memberCaller.decision.deleteDecision({
        instanceId: instance.instance.id,
      }),
    ).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
  });

  it('should require authentication', async () => {
    const caller = createCaller({
      session: null,
      user: null,
    } as never);

    await expect(
      caller.decision.deleteDecision({
        instanceId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toThrow();
  });
});

describeDecisionAccessTierGating('deleteDecision', {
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
        caller.decision.deleteDecision({ instanceId: instance.instance.id }),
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
        caller.decision.deleteDecision({ instanceId: instance.instance.id }),
        'anon',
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
        caller.decision.deleteDecision({ instanceId: instance.instance.id }),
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

      await caller.decision.deleteDecision({
        instanceId: instance.instance.id,
      });
    },
  ),
});

describe.concurrent('deleteDecision: form schema rows', () => {
  it('given a row in use by a proposal, when the decision is deleted, then the instance and the row are gone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceTemplate,
    });
    const processInstanceId = setup.instance.instance.id;
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const row = await insertFormSchema({
      processInstanceId,
      name: 'Ballot entry',
      schema: entrySchema,
    });

    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId,
      proposalData: { title: 'Entry' },
    });
    await attachFormSchema(proposal.id, row.id);

    await caller.decision.deleteDecision({ instanceId: processInstanceId });

    const [deletedInstance, deletedRow, deletedProposal] = await Promise.all([
      db.query.processInstances.findFirst({ where: { id: processInstanceId } }),
      db.query.formSchemas.findFirst({ where: { id: row.id } }),
      db.query.proposals.findFirst({ where: { id: proposal.id } }),
    ]);
    expect(deletedInstance).toBeUndefined();
    expect(deletedRow).toBeUndefined();
    expect(deletedProposal).toBeUndefined();
  });
});
