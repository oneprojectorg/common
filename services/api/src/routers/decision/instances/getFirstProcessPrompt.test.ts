import { FIRST_PROCESS_PROMPT_LAUNCH_DATE } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { ProcessStatus, processInstances, processPhases } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { appRouter } from '../..';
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

const DAY = 24 * 60 * 60 * 1000;
const launch = new Date(FIRST_PROCESS_PROMPT_LAUNCH_DATE).getTime();

/** Marks the process completed, its last phase ending at `lastEndDate`. */
async function completeInstance(instanceId: string, lastEndDate: Date) {
  const instance = await db.query.processInstances.findFirst({
    where: { id: instanceId },
  });
  if (!instance) {
    throw new Error(`No instance ${instanceId}`);
  }

  const instanceData = instance.instanceData as {
    phases: { endDate?: string }[];
  };
  const phases = instanceData.phases.map((phase, index) =>
    index === instanceData.phases.length - 1
      ? { ...phase, endDate: lastEndDate.toISOString() }
      : phase,
  );

  await db
    .update(processInstances)
    .set({
      status: ProcessStatus.COMPLETED,
      instanceData: { ...instanceData, phases },
    })
    .where(eq(processInstances.id, instanceId));

  // The phase rows win over the blob wherever an instance has them.
  const lastRow = await db.query.processPhases.findFirst({
    where: { processInstanceId: instanceId },
    orderBy: { sortOrder: 'desc' },
  });
  if (lastRow) {
    await db
      .update(processPhases)
      .set({
        data: sql`${processPhases.data} || ${JSON.stringify({ endDate: lastEndDate.toISOString() })}::jsonb`,
      })
      .where(eq(processPhases.id, lastRow.id));
  }
}

describe.concurrent('getFirstProcessPrompt', () => {
  it('is eligible with no processes at all', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup();
    const member = await testData.createMemberUser({
      organization: setup.organization,
    });

    const caller = await createAuthenticatedCaller(member.email);

    expect(await caller.decision.getFirstProcessPrompt()).toEqual({
      isEligible: true,
    });
  });

  it('is not eligible while part of an active process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    const caller = await createAuthenticatedCaller(member.email);

    expect(await caller.decision.getFirstProcessPrompt()).toEqual({
      isEligible: false,
    });
  });

  it('is eligible when part of a process that ended before the launch', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    await completeInstance(
      setup.instance.instance.id,
      new Date(launch - 30 * DAY),
    );
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    const caller = await createAuthenticatedCaller(member.email);

    expect(await caller.decision.getFirstProcessPrompt()).toEqual({
      isEligible: true,
    });
  });

  it('is not eligible when part of a process that ended after the launch', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
    });
    await completeInstance(setup.instance.instance.id, new Date(launch + DAY));
    const member = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });

    const caller = await createAuthenticatedCaller(member.email);

    expect(await caller.decision.getFirstProcessPrompt()).toEqual({
      isEligible: false,
    });
  });

  it('is not eligible once the viewer has created a process', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup();
    const member = await testData.createMemberUser({
      organization: setup.organization,
    });
    // A draft of their own, as the setup wizard makes it.
    await testData.createInstanceForProcess({
      process: setup.process,
      user: { ...setup.user, id: member.authUserId, email: member.email },
      name: 'My first draft',
    });

    const caller = await createAuthenticatedCaller(member.email);

    expect(await caller.decision.getFirstProcessPrompt()).toEqual({
      isEligible: false,
    });
  });
});
