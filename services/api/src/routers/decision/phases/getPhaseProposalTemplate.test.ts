import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
import {
  entrySchema,
  insertFormSchema,
  instanceTemplate,
  setCurrentPhaseFormSchema,
} from '../../../test/helpers/formSchemaTestUtils';
import {
  accessTierGatingCell,
  describeDecisionAccessTierGating,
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

/** Leaves the instance without its own template, as an instance made before templates were copied. */
async function removeInstanceTemplate(instanceId: string) {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
    columns: { instanceData: true },
  });
  if (!instance?.instanceData) {
    throw new Error(`Instance ${instanceId} has no instance data`);
  }
  await db
    .update(processInstances)
    .set({
      instanceData: { ...instance.instanceData, proposalTemplate: undefined },
    })
    .where(eq(processInstances.id, instanceId));
}

describe.concurrent('getPhaseProposalTemplate', () => {
  it('returns the form schema row of the current phase when the phase names one, and the instance template for another phase', async ({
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
    const row = await insertFormSchema({
      processInstanceId,
      name: 'Phase form',
      schema: entrySchema,
    });
    await setCurrentPhaseFormSchema(processInstanceId, row.id);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getPhaseProposalTemplate({ processInstanceId }),
    ).toEqual({ proposalTemplate: entrySchema });
    expect(
      await caller.decision.getPhaseProposalTemplate({
        processInstanceId,
        phaseId: 'final',
      }),
    ).toEqual({ proposalTemplate: instanceTemplate });
  });

  it('returns the instance template when the current phase names no form schema row', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      proposalTemplate: instanceTemplate,
    });

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseProposalTemplate({
      processInstanceId: setup.instance.instance.id,
    });

    expect(result).toEqual({ proposalTemplate: instanceTemplate });
  });

  it('returns the process template when the instance has none of its own', async ({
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
    await removeInstanceTemplate(processInstanceId);

    const caller = await createAuthenticatedCaller(setup.userEmail);
    const result = await caller.decision.getPhaseProposalTemplate({
      processInstanceId,
    });

    expect(result).toEqual({ proposalTemplate: instanceTemplate });
  });

  it('throws NOT_FOUND when the phase names a form schema row that does not exist', async ({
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
    await setCurrentPhaseFormSchema(processInstanceId, randomUUID());

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await expect(
      caller.decision.getPhaseProposalTemplate({ processInstanceId }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('returns FORBIDDEN for a user with no access to the instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: false,
      proposalTemplate: instanceTemplate,
    });
    // Another organization, so the organization fallback grants no read.
    const separateOrgSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });
    const outsider = await testData.createMemberUser({
      organization: separateOrgSetup.organization,
      instanceProfileIds: [],
    });

    const outsiderCaller = await createAuthenticatedCaller(outsider.email);

    await expect(
      outsiderCaller.decision.getPhaseProposalTemplate({
        processInstanceId: setup.instance.instance.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });
});

describeDecisionAccessTierGating('getPhaseProposalTemplate', {
  noJwtNonPublic: accessTierGatingCell(
    'admits no-JWT caller past the tier gate',
    async ({ task, onTestFinished, callers }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const setup = await testData.createDecisionSetup({
        instanceCount: 1,
        grantAccess: true,
      });
      const caller = await callers.noJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseProposalTemplate({
          processInstanceId: setup.instance.instance.id,
        }),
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
      const caller = await callers.anonJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseProposalTemplate({
          processInstanceId: setup.instance.instance.id,
        }),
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
      const caller = await callers.userJwt();

      await expectPassesAccessTierGate(
        caller.decision.getPhaseProposalTemplate({
          processInstanceId: setup.instance.instance.id,
        }),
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
      const caller = await callers.networkJwt(setup.userEmail);

      await expectPassesAccessTierGate(
        caller.decision.getPhaseProposalTemplate({
          processInstanceId: setup.instance.instance.id,
        }),
      );
    },
  ),
});
