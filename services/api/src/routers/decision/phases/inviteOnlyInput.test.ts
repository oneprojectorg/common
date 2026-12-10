import { describe, expect, it } from 'vitest';

import {
  type OnTestFinished,
  loadPhaseRows,
  setupPhase,
} from '../../../test/helpers/phaseTestUtils';

/** A draft decision whose one phase was made invite-only through updatePhase. */
const setupInviteOnlyPhase = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const setup = await setupPhase(task, onTestFinished);
  const instanceId = setup.phase.processInstanceId;
  await setup.adminCaller.decision.updatePhase({
    phaseId: setup.phase.id,
    data: { inviteOnly: true },
  });
  const loadInviteOnly = async () =>
    (await loadPhaseRows(instanceId)).map(({ data }) => data.inviteOnly);
  expect(await loadInviteOnly()).toEqual([true]);

  return { ...setup, instanceId, loadInviteOnly };
};

describe.concurrent('the invite-only flag of a phase', () => {
  it('keeps the flag when a decision save carries another value for it', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, instanceId, loadInviteOnly } =
      await setupInviteOnlyPhase(task, onTestFinished);
    // What a builder that loaded the phase before the toggle sends back.
    const stale = { phaseId: phase.slug, name: 'Renamed', inviteOnly: false };

    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      phases: [stale],
    });

    expect(await loadPhaseRows(instanceId)).toMatchObject([
      { name: 'Renamed', data: { inviteOnly: true } },
    ]);
    expect(await loadInviteOnly()).toEqual([true]);
  });

  it('keeps the flag when a decision save leaves it out', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, instanceId } = await setupInviteOnlyPhase(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      phases: [{ phaseId: phase.slug, name: 'Renamed' }],
    });

    expect(await loadPhaseRows(instanceId)).toMatchObject([
      { name: 'Renamed', data: { inviteOnly: true } },
    ]);
  });

  it('takes no flag for a new phase from createPhase or a decision save', async ({
    task,
    onTestFinished,
  }) => {
    const {
      phase,
      adminCaller,
      instanceId,
      loadInviteOnly,
      trackProfileForCleanup,
    } = await setupInviteOnlyPhase(task, onTestFinished);
    const flagged = { description: 'By invitation', inviteOnly: true };

    const created = await adminCaller.decision.createPhase({
      instanceId,
      name: 'Created',
      sortOrder: 1,
      data: flagged,
    });
    trackProfileForCleanup(created.profileId);
    await adminCaller.decision.updateDecisionInstance({
      instanceId,
      phases: [
        { phaseId: phase.slug },
        { phaseId: created.slug },
        { phaseId: 'minted', name: 'Minted', ...flagged },
      ],
    });
    for (const row of await loadPhaseRows(instanceId)) {
      trackProfileForCleanup(row.profileId);
    }

    expect(await loadInviteOnly()).toEqual([true, undefined, undefined]);
    expect(await loadPhaseRows(instanceId)).toMatchObject([
      {},
      { data: { description: flagged.description } },
      { data: { description: flagged.description } },
    ]);
  });

  it('turns the flag off through updatePhase', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, loadInviteOnly } = await setupInviteOnlyPhase(
      task,
      onTestFinished,
    );

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: false },
    });

    expect(await loadInviteOnly()).toEqual([false]);
  });
});
