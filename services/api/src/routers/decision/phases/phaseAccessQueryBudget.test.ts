import {
  assertProfileTypeAccess,
  getProfileAccessRoles,
  invalidateProfileUserCacheForProfile,
  runWithRequestCache,
} from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, ProcessStatus } from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it, vi } from 'vitest';

import { setupInviteePhase } from '../../../test/helpers/phaseInviteeTestUtils';
import type { OnTestFinished } from '../../../test/helpers/phaseTestUtils';

/** The SQL statements the run sends outside a transaction, in order. */
const recordStatements = async (run: () => Promise<unknown>) => {
  const unsafe = vi.spyOn(db.$client, 'unsafe');
  try {
    await run();
    return unsafe.mock.calls.map(([statement]) => statement);
  } finally {
    unsafe.mockRestore();
  }
};

const readsPhases = (statement: string) =>
  statement.includes('"decision_process_phases"');

/** A published decision on its first phase, with nobody on an invite list. */
const setupPublishedDecision = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const setup = await setupInviteePhase(task, onTestFinished, 'voting');
  await setup.adminCaller.decision.updateDecisionInstance({
    instanceId: setup.phase.processInstanceId,
    status: ProcessStatus.PUBLISHED,
  });
  const admin = await db.query.users.findFirst({
    where: { email: setup.adminEmail },
    columns: { authUserId: true },
  });
  if (!admin) {
    throw new Error('Fixture admin not found');
  }
  return { ...setup, admin: { id: admin.authUserId } };
};

// Plain describe: a statement of a concurrent sibling would land in the count.
describe('statements of an access check on a decision', () => {
  it('reads no phase for the public and for a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const { decisionProfileId, createAccount } = await setupPublishedDecision(
      task,
      onTestFinished,
    );
    await new TestDecisionsDataManager(
      task.id,
      onTestFinished,
    ).makeDecisionPublic(decisionProfileId, permission.READ);
    const nonMember = await createAccount();
    const { profile, adminUser } = await new TestProfileUserDataManager(
      task.id,
      onTestFinished,
    ).createProfile();

    await invalidateProfileUserCacheForProfile(profile.id);
    const onOtherProfile = await recordStatements(() =>
      getProfileAccessRoles({
        user: { id: adminUser.authUserId },
        profileId: profile.id,
      }),
    );
    await invalidateProfileUserCacheForProfile(decisionProfileId);
    const signedOut = await recordStatements(async () =>
      expect(
        await getProfileAccessRoles({ profileId: decisionProfileId }),
      ).not.toEqual([]),
    );
    await invalidateProfileUserCacheForProfile(decisionProfileId);
    const signedIn = await recordStatements(async () =>
      expect(
        await getProfileAccessRoles({
          user: { id: nonMember.authUserId },
          profileId: decisionProfileId,
        }),
      ).not.toEqual([]),
    );

    // The caller's own grants and the public grant are read apart.
    expect(onOtherProfile).toHaveLength(2);
    expect(signedOut).toHaveLength(1);
    expect(signedIn).toHaveLength(2);
    expect([...signedOut, ...signedIn].filter(readsPhases)).toEqual([]);
  });

  it('reads the current phase once for a member, and once per request', async ({
    task,
    onTestFinished,
  }) => {
    const { decisionProfileId, admin } = await setupPublishedDecision(
      task,
      onTestFinished,
    );
    const readRoles = () =>
      getProfileAccessRoles({ user: admin, profileId: decisionProfileId });

    await invalidateProfileUserCacheForProfile(decisionProfileId);
    const oneCall = await recordStatements(readRoles);
    await invalidateProfileUserCacheForProfile(decisionProfileId);
    const twoCallsInOneRequest = await recordStatements(() =>
      runWithRequestCache(async () => {
        await readRoles();
        await readRoles();
      }),
    );

    // The member's own grants, the public grant, then the phases.
    expect(oneCall.map(readsPhases)).toEqual([false, false, true]);
    expect(twoCallsInOneRequest.map(readsPhases)).toEqual([false, false, true]);
  });

  it('reads no phase when the role of the caller passes the profile type check', async ({
    task,
    onTestFinished,
  }) => {
    const { decisionProfileId, admin } = await setupPublishedDecision(
      task,
      onTestFinished,
    );

    const statements = await recordStatements(() =>
      assertProfileTypeAccess({
        user: admin,
        profileIds: [decisionProfileId],
        policies: {
          [EntityType.DECISION]: { decisions: permission.READ },
        },
      }),
    );

    // The profile types, then the roles of the caller.
    expect(statements.map(readsPhases)).toEqual([false, false]);
  });
});
