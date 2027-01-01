import { setProcessVisibility } from '@op/common';
import {
  TestDecisionsDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating';
import { setupInviteePhase } from '../../../test/helpers/phaseInviteeTestUtils';
import { createAuthenticatedCaller } from '../../../test/supabase-utils';

const MISSING_INSTANCE_ID = '00000000-0000-0000-0000-000000000000';

describeAccessTierGating('decision.getMyProcessVisibility', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.decision.getMyProcessVisibility({
        processInstanceId: MISSING_INSTANCE_ID,
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'admits anon-JWT caller past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.decision.getMyProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
        }),
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits out-of-network user-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.decision.getMyProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
        }),
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.getMyProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
        }),
      );
    },
  ),
});

describe.concurrent('decision.getMyProcessVisibility', () => {
  it('returns the caller’s own participant number while they stay anonymous', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    if (!instance.profileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instance.profileId],
    });
    const caller = await createAuthenticatedCaller(member.email);

    expect(
      await caller.decision.getMyProcessVisibility({
        processInstanceId: instance.id,
      }),
    ).toEqual({ isAnonymous: false, participantNumber: null });

    await setAnonymousParticipation(instance.id);
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });

    expect(
      await caller.decision.getMyProcessVisibility({
        processInstanceId: instance.id,
      }),
    ).toEqual({
      isAnonymous: true,
      participantNumber: visibility.participantNumber,
    });
  });

  it(
    'answers a caller without decision access with their own empty visibility',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const setup = await setupInviteePhase(task, onTestFinished, 'voting');
      const outsider = await setup.createAccount();
      const outsiderCaller = await createAuthenticatedCaller(outsider.email);

      expect(
        await outsiderCaller.decision.getMyProcessVisibility({
          processInstanceId: setup.phase.processInstanceId,
        }),
      ).toEqual({ isAnonymous: false, participantNumber: null });
    },
  );

  it('answers an unknown process the same way as a process without a pseudonym', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const caller = await createAuthenticatedCaller(setup.userEmail);

    expect(
      await caller.decision.getMyProcessVisibility({
        processInstanceId: MISSING_INSTANCE_ID,
      }),
    ).toEqual({ isAnonymous: false, participantNumber: null });
  });
});
