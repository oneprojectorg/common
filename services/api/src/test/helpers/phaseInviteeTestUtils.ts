import { type PhaseRulesPreset, getPresetRules } from '@op/common/client';
import { TestProfileUserDataManager } from '@op/common/testing';
import { and, db, eq, isNull } from '@op/db/client';
import { profileInvites } from '@op/db/schema';

import { type OnTestFinished, setupPhase } from './phaseTestUtils';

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

  const { decisionProfileId } = setup;

  /** A further phase of the decision, of the given kind. */
  const addPhase = async (
    preset: PhaseRulesPreset = 'submissions',
    sortOrder = 1,
  ) => {
    const created = await setup.adminCaller.decision.createPhase({
      instanceId: setup.phase.processInstanceId,
      name: preset,
      sortOrder,
      data: { rules: getPresetRules(preset) },
    });
    setup.trackProfileForCleanup(created.profileId);
    return created;
  };

  const accounts = new TestProfileUserDataManager(task.id, onTestFinished);
  const createAccount = async () => {
    const account = await accounts.createStandaloneUser();
    // Inviting to a phase can create a decision invite and an allowList row.
    accounts.trackProfileInvite(account.email, decisionProfileId);
    return account;
  };

  return { ...setup, addPhase, createAccount };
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

/** The one pending decision invite of the person. Throws when there is none. */
export const loadPendingDecisionInvite = async (person: {
  decisionProfileId: string;
  email: string;
}) => {
  const [invite] = await loadPendingDecisionInvites(person);
  if (!invite) {
    throw new Error('Expected a pending decision invite');
  }
  return invite;
};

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
