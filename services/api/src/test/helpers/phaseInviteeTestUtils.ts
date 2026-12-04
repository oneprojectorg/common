import { type PhaseRulesPreset, getPresetRules } from '@op/common/client';
import { TestProfileUserDataManager } from '@op/common/testing';
import { and, db, eq, isNull } from '@op/db/client';
import { profileInvites } from '@op/db/schema';

import { setupPhase } from './phaseTestUtils';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/** A draft decision with one phase of the given kind, and accounts to invite to it. */
export async function setupInviteePhase(
  task: { id: string },
  onTestFinished: OnTestFinished,
  preset: PhaseRulesPreset = 'voting',
) {
  const setup = await setupPhase(task, onTestFinished);
  await setup.adminCaller.decision.updatePhase({
    phaseId: setup.phase.id,
    data: { rules: getPresetRules(preset) },
  });

  const instance = await db.query.processInstances.findFirst({
    where: { id: setup.phase.processInstanceId },
    columns: { profileId: true },
  });
  if (!instance?.profileId) {
    throw new Error('Fixture decision has no profile');
  }
  const decisionProfileId = instance.profileId;

  const accounts = new TestProfileUserDataManager(task.id, onTestFinished);
  const createAccount = async () => {
    const account = await accounts.createStandaloneUser();
    // Inviting to a phase can create a decision invite and an allowList row.
    accounts.trackProfileInvite(account.email, decisionProfileId);
    return account;
  };

  return { ...setup, decisionProfileId, createAccount };
}

/** A member's roles and direct permissions (zone name → bits) on a profile. */
export const loadMemberGrants = async ({
  profileId,
  authUserId,
}: {
  profileId: string;
  authUserId: string;
}) => {
  const members = await db.query.profileUsers.findMany({
    where: { profileId, authUserId },
    with: {
      roles: true,
      zonePermissions: { with: { accessZone: { columns: { name: true } } } },
    },
  });

  return members.map((member) => ({
    profileUserId: member.id,
    roleCount: member.roles.length,
    permissions: Object.fromEntries(
      member.zonePermissions.map((row) => [
        row.accessZone.name,
        row.permission,
      ]),
    ),
  }));
};

export const loadPendingDecisionInvites = async ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: string;
}) =>
  db.query.profileInvites.findMany({
    where: {
      profileId: decisionProfileId,
      email: email.toLowerCase(),
      acceptedOn: { isNull: true },
    },
  });

/** What declining or deleting the invite leaves: no pending decision invite. */
export const deletePendingDecisionInvites = async ({
  decisionProfileId,
  email,
}: {
  decisionProfileId: string;
  email: string;
}) => {
  await db
    .delete(profileInvites)
    .where(
      and(
        eq(profileInvites.profileId, decisionProfileId),
        eq(profileInvites.email, email.toLowerCase()),
        isNull(profileInvites.acceptedOn),
      ),
    );
};
