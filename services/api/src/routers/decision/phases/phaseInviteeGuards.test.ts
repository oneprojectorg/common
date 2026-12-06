import { describe, expect, it } from 'vitest';

import {
  loadMemberGrants,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';
import { createUnauthenticatedCaller } from '../../../test/helpers/phaseTestUtils';

describe.concurrent('phase invitees', () => {
  it('lets only an admin of the decision read and change the invite list of a phase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, createMemberCaller, createAccount } =
      await setupInviteePhase(task, onTestFinished);
    const invitee = await adminCaller.decision.addPhaseInvitee({
      phaseId: phase.id,
      email: (await createAccount()).email,
    });
    const newcomer = await createAccount();
    const onPhase = { phaseId: phase.id };
    const ofInvitee = { ...onPhase, profileUserId: invitee.profileUserId };

    const callEach = (
      caller: Awaited<ReturnType<typeof createMemberCaller>>,
    ) => [
      () => caller.decision.listPhaseInvitees(onPhase),
      () =>
        caller.decision.addPhaseInvitee({ ...onPhase, email: newcomer.email }),
      () => caller.decision.removePhaseInvitee(ofInvitee),
      () => caller.decision.resendPhaseInvite(ofInvitee),
      () =>
        caller.decision.copyPhaseInvitees({
          ...onPhase,
          sourcePhaseId: phase.id,
        }),
    ];

    // A member of the decision who does not administer it.
    for (const call of callEach(await createMemberCaller())) {
      await expect(call()).rejects.toMatchObject({
        cause: { name: 'UnauthorizedError' },
      });
    }
    for (const call of callEach(await createUnauthenticatedCaller())) {
      await expect(call()).rejects.toMatchObject({
        cause: { name: 'AccessTierError', callerTier: 'none' },
      });
    }

    // Nothing changed: the invitee is still listed and the newcomer is not.
    expect(
      (await adminCaller.decision.listPhaseInvitees(onPhase)).items,
    ).toMatchObject([{ profileUserId: invitee.profileUserId }]);
    expect(
      await loadMemberGrants({
        profileId: phase.profileId,
        authUserId: newcomer.authUserId,
      }),
    ).toEqual([]);
  });
});
