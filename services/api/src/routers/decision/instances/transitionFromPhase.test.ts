import { type DecisionInstanceData } from '@op/common';
import { TestDecisionsDataManager, syncPhaseRows } from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import {
  ProcessStatus,
  decisionProcesses,
  processInstances,
  stateTransitionHistory,
} from '@op/db/schema';
import { event } from '@op/events';
import { type MockInstance, describe, expect, it } from 'vitest';

import { appRouter } from '../..';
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

/**
 * Helper to create a published instance with admin access.
 * Default testMinimalSchema has 2 phases: initial → final.
 */
async function createPublishedInstance(testData: TestDecisionsDataManager) {
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
    status: ProcessStatus.PUBLISHED,
  });

  const instance = setup.instance;

  return { setup, instance };
}

describe('transitionFromPhase', () => {
  it('should advance from initial to final phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const mockSend = event.send as unknown as MockInstance;

    const result = await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });

    expect(result.previousPhaseId).toBe('initial');
    expect(result.currentPhaseId).toBe('final');

    // Verify DB state
    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });

    expect(dbInstance!.currentStateId).toBe('final');

    const account = await caller.account.getMyAccount();
    if (!account) {
      throw new Error('Expected the caller to have an account');
    }
    const expectedProperties = {
      process_id: instance.instance.id,
      from_phase_id: 'initial',
      to_phase_id: 'final',
      to_phase_kind: 'results',
      trigger: 'manual',
    };
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: account.authUserId,
      event: 'phase_transition_confirmed',
      properties: expectedProperties,
    });
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: account.authUserId,
      event: 'results_phase_reached',
      properties: expectedProperties,
    });
    // Nothing is held for approval, so the advance itself publishes results.
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: account.authUserId,
      event: 'results_published',
      properties: expect.objectContaining({
        process_id: instance.instance.id,
        path: 'phase_advance',
        trigger: 'manual',
        published_by_user_id: account.authUserId,
        is_republish: false,
      }),
    });

    // phaseTransitioned fires unconditionally on every successful advance —
    // the notification function gates on selectionsAreConfirmed at delivery
    // time, not at emission time.
    const transitionCalls = mockSend.mock.calls.filter(
      (call: unknown[]) =>
        (call[0] as { name: string; data: { processInstanceId: string } })
          .name === 'decision/phase-transitioned' &&
        (call[0] as { data: { processInstanceId: string } }).data
          .processInstanceId === instance.instance.id,
    );
    expect(transitionCalls).toHaveLength(1);
    expect(transitionCalls[0]![0]).toMatchObject({
      name: 'decision/phase-transitioned',
      data: {
        processInstanceId: instance.instance.id,
        fromPhaseId: 'initial',
        toPhaseId: 'final',
      },
    });
  });

  it('should record transition in history with manual flag', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });

    const history = await db.query.stateTransitionHistory.findFirst({
      where: { processInstanceId: instance.instance.id },
    });

    expect(history).toBeDefined();
    expect(history!.fromStateId).toBe('initial');
    expect(history!.toStateId).toBe('final');
    expect(history!.transitionData).toEqual({ manual: true });
    expect(history!.triggeredByProfileId).toBeDefined();
  });

  it('should reject transition on draft instance', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);

    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });

    const instance = setup.instance;

    // Instance is DRAFT by default — do not publish
    const caller = await createAuthenticatedCaller(setup.userEmail);

    const mockSend = event.send as unknown as MockInstance;

    await expect(
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
    ).rejects.toThrow('Instance must be published');

    // No phase transition event should have been dispatched for this instance
    // (filter by instanceId to avoid interference from concurrent tests)
    const transitionCalls = mockSend.mock.calls.filter(
      (call: unknown[]) =>
        (call[0] as { name: string; data: { processInstanceId: string } })
          .name === 'decision/phase-transitioned' &&
        (call[0] as { data: { processInstanceId: string } }).data
          .processInstanceId === instance.instance.id,
    );
    expect(transitionCalls).toHaveLength(0);
  });

  it('should reject transition when already on final phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Advance to final
    await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });

    // Try again — should fail
    await expect(
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
    ).rejects.toThrow('Already on final phase');
  });

  it('should reject transition for non-admin user', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { instance } = await createPublishedInstance(testData);

    // Create a separate user with no access to this instance
    const separateSetup = await testData.createDecisionSetup({
      instanceCount: 0,
    });

    const unauthorizedCaller = await createAuthenticatedCaller(
      separateSetup.userEmail,
    );

    await expect(
      unauthorizedCaller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
    ).rejects.toThrow();
  });

  it('should reject when fromPhaseId does not match actual phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Caller passes a stale phase ID — instance is on 'initial', not 'someOldPhase'
    await expect(
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
        fromPhaseId: 'someOldPhase',
      }),
    ).rejects.toThrow(/Instance is on phase 'initial'/);

    // Verify the instance was NOT advanced
    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(dbInstance!.currentStateId).toBe('initial');
  });

  it('should advance when fromPhaseId matches actual phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
      fromPhaseId: 'initial',
    });

    expect(result.previousPhaseId).toBe('initial');
    expect(result.currentPhaseId).toBe('final');
  });

  it('should reject a stale fromPhaseId after the phase has already advanced', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // First call advances initial → final
    await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
      fromPhaseId: 'initial',
    });

    // Second call with the same fromPhaseId should be rejected as a conflict —
    // the instance has moved on, so the caller's view is stale.
    await expect(
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
        fromPhaseId: 'initial',
      }),
    ).rejects.toThrow(/Instance is on phase 'final'/);
  });

  it('should reject concurrent transitions via optimistic lock', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // Fire two transitions concurrently — one should succeed, one should fail
    const results = await Promise.allSettled([
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
    ]);

    const successes = results.filter((r) => r.status === 'fulfilled');
    const failures = results.filter((r) => r.status === 'rejected');

    // With a 2-phase schema, first advance goes initial→final, second fails
    // (either "already advanced" or "already on final phase")
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
  });

  it('should advance through a 3-phase schema correctly', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    // Patch the process schema and instance data to have 3 phases
    const threePhaseSchema = {
      id: 'initial',
      name: 'Initial Phase',
      phases: [
        {
          id: 'phase1',
          name: 'Phase 1',
          rules: {
            proposals: { submit: true },
            voting: { submit: false },
            advancement: { method: 'manual' as const },
          },
        },
        {
          id: 'phase2',
          name: 'Phase 2',
          rules: {
            proposals: { submit: false },
            voting: { submit: true },
            advancement: { method: 'manual' as const },
          },
        },
        {
          id: 'phase3',
          name: 'Phase 3',
          rules: {
            proposals: { submit: false },
            voting: { submit: false },
            advancement: { method: 'manual' as const },
          },
        },
      ],
    };

    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    const instanceData = dbInstance!.instanceData as DecisionInstanceData;

    await db
      .update(processInstances)
      .set({
        currentStateId: 'phase1',
        instanceData: {
          ...instanceData,
          phases: [
            {
              phaseId: 'phase1',
              startDate: new Date().toISOString(),
              endDate: new Date(Date.now() + 7 * 86400000).toISOString(),
            },
            {
              phaseId: 'phase2',
              startDate: new Date(Date.now() + 7 * 86400000).toISOString(),
              endDate: new Date(Date.now() + 14 * 86400000).toISOString(),
            },
            {
              phaseId: 'phase3',
              startDate: new Date(Date.now() + 14 * 86400000).toISOString(),
              endDate: new Date(Date.now() + 21 * 86400000).toISOString(),
            },
          ],
        },
      })
      .where(eq(processInstances.id, instance.instance.id));
    await syncPhaseRows(instance.instance.id);

    // Also update the process schema to include all 3 phases
    await db
      .update(decisionProcesses)
      .set({ processSchema: threePhaseSchema })
      .where(eq(decisionProcesses.id, dbInstance!.processId!));

    const caller = await createAuthenticatedCaller(setup.userEmail);

    // First transition: phase1 → phase2 (not final, should NOT trigger processResults)
    const result1 = await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });
    expect(result1.previousPhaseId).toBe('phase1');
    expect(result1.currentPhaseId).toBe('phase2');

    // Second transition: phase2 → phase3 (final phase)
    const result2 = await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });
    expect(result2.previousPhaseId).toBe('phase2');
    expect(result2.currentPhaseId).toBe('phase3');

    // Third transition should fail — already on final
    await expect(
      caller.decision.transitionFromPhase({
        instanceId: instance.instance.id,
      }),
    ).rejects.toThrow('Already on final phase');

    // Verify history has 2 transitions
    const history = await db
      .select()
      .from(stateTransitionHistory)
      .where(
        eq(stateTransitionHistory.processInstanceId, instance.instance.id),
      );
    expect(history.length).toBe(2);
    expect(history.map((h) => h.fromStateId).sort()).toEqual([
      'phase1',
      'phase2',
    ]);
  });

  it('should run results processing when transitioning to final phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { setup, instance } = await createPublishedInstance(testData);

    const caller = await createAuthenticatedCaller(setup.userEmail);

    const result = await caller.decision.transitionFromPhase({
      instanceId: instance.instance.id,
    });

    expect(result.previousPhaseId).toBe('initial');
    expect(result.currentPhaseId).toBe('final');

    const dbInstance = await db.query.processInstances.findFirst({
      where: { id: instance.instance.id },
    });
    expect(dbInstance!.currentStateId).toBe('final');
  });
});

describeDecisionAccessTierGating('transitionFromPhase', {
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
        caller.decision.transitionFromPhase({
          instanceId: instance.instance.id,
        }),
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
        caller.decision.transitionFromPhase({
          instanceId: instance.instance.id,
        }),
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
        caller.decision.transitionFromPhase({
          instanceId: instance.instance.id,
        }),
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

      await expect(
        caller.decision.transitionFromPhase({
          instanceId: instance.instance.id,
        }),
      ).rejects.not.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    },
  ),
});
