import { db } from '@op/db/client';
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
const REFUSED = { cause: { name: 'UnauthorizedError' } };

describeAccessTierGating('decision.setProcessVisibility', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.decision.setProcessVisibility({
        processInstanceId: MISSING_INSTANCE_ID,
        isAnonymous: true,
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.decision.setProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
          isAnonymous: true,
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits out-of-network user-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.decision.setProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
          isAnonymous: true,
        }),
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.decision.setProcessVisibility({
          processInstanceId: MISSING_INSTANCE_ID,
          isAnonymous: true,
        }),
      );
    },
  ),
});

describe.concurrent('decision.setProcessVisibility', () => {
  it(
    'refuses a caller who cannot read the decision and writes nothing',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const setup = await setupInviteePhase(task, onTestFinished, 'voting');
      const instanceId = setup.phase.processInstanceId;
      const outsider = await setup.createAccount();
      const outsiderCaller = await createAuthenticatedCaller(outsider.email);

      for (const isAnonymous of [true, false]) {
        await expect(
          outsiderCaller.decision.setProcessVisibility({
            processInstanceId: instanceId,
            isAnonymous,
          }),
        ).rejects.toMatchObject(REFUSED);
      }

      expect(
        await db.query.processPseudonyms.findMany({
          where: {
            profileId: setup.decisionProfileId,
            authUserId: outsider.authUserId,
          },
        }),
      ).toEqual([]);
    },
  );

  it(
    'follows the setting the admin saves in the process settings',
    { timeout: 60_000 },
    async ({ task, onTestFinished }) => {
      const setup = await setupInviteePhase(task, onTestFinished, 'voting');
      const processInstanceId = setup.phase.processInstanceId;
      const memberEmail = await setup.createMemberEmail();
      const memberCaller = await createAuthenticatedCaller(memberEmail);
      const saveSetting = (allowAnonymousParticipation: boolean) =>
        setup.adminCaller.decision.updateDecisionInstance({
          instanceId: processInstanceId,
          config: { allowAnonymousParticipation },
        });

      await expect(
        memberCaller.decision.setProcessVisibility({
          processInstanceId,
          isAnonymous: true,
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });

      await saveSetting(true);
      expect(
        await memberCaller.decision.setProcessVisibility({
          processInstanceId,
          isAnonymous: true,
        }),
      ).toMatchObject({ isAnonymous: true });

      await saveSetting(false);
      await expect(
        memberCaller.decision.setProcessVisibility({
          processInstanceId,
          isAnonymous: true,
        }),
      ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
    },
  );
});
