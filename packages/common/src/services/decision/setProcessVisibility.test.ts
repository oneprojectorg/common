import { TestDecisionsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProposalStatus, profiles } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../../utils';
import { getProfileUserWithRelations } from '../profile/getProfileUserWithRelations';
import { getProposal } from './getProposal';
import { setProcessVisibility } from './setProcessVisibility';

const requireProfileId = (instance: { profileId: string | null }): string => {
  if (!instance.profileId) {
    throw new Error('Test setup created an instance without a profile');
  }
  return instance.profileId;
};

// A member can hold several rows on one profile (creator, grant, the
// visibility row), so assertions read the whole pair.
const readMembershipRows = async ({
  instanceProfileId,
  authUserId,
}: {
  instanceProfileId: string;
  authUserId: string;
}) =>
  db.query.profileUsers.findMany({
    where: { profileId: instanceProfileId, authUserId },
    columns: { name: true, email: true, isAnonymous: true },
    with: { roles: true },
  });

describe.concurrent('setProcessVisibility', () => {
  it('flips every membership row of the pair to the pseudonym with no email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    expect(visibility.isAnonymous).toBe(true);
    expect(visibility.name).toMatch(/^Participant \d+$/);

    const rows = await readMembershipRows({
      instanceProfileId: requireProfileId(instance),
      authUserId: setup.user.id,
    });
    expect(rows.length).toBeGreaterThan(0);
    // One named sibling left behind would leak the identity through the
    // member listing, so the whole pair carries the pseudonym and no email.
    for (const row of rows) {
      expect(row).toMatchObject({
        isAnonymous: true,
        name: visibility.name,
        email: null,
      });
    }
  });

  it('creates a role-free row for a public participant with no membership', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = requireProfileId(instance);
    await testData.makeDecisionPublic(instanceProfileId);

    const participant = await testData.createMemberUser({
      organization: { id: setup.organization.id },
    });

    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: participant.user,
    });
    expect(visibility.isAnonymous).toBe(true);

    const rows = await readMembershipRows({
      instanceProfileId,
      authUserId: participant.user.id,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      isAnonymous: true,
      name: visibility.name,
      email: null,
    });
    expect(rows[0]?.roles).toEqual([]);
  });

  it('keeps the member listing on the pseudonym, never the account profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    const rows = await db.query.profileUsers.findMany({
      where: {
        profileId: requireProfileId(instance),
        authUserId: setup.user.id,
      },
      columns: { id: true },
    });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const resolved = await getProfileUserWithRelations(row.id);
      expect(resolved?.name).toBe(visibility.name);
      expect(resolved?.email).toBeNull();
      // The account's profile would carry the real name, bio and avatar.
      expect(resolved?.profile).toBeNull();
    }
  });

  it('keeps the pseudonym on a repeated anonymous choice', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    const first = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    const second = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    expect(second).toEqual(first);
  });

  it('mints the next number above the ones in use on the profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = requireProfileId(instance);
    await testData.makeDecisionPublic(instanceProfileId);

    const first = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    const participant = await testData.createMemberUser({
      organization: { id: setup.organization.id },
    });
    const second = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: participant.user,
    });

    expect(first.name).toBe('Participant 1');
    expect(second.name).toBe('Participant 2');
  });

  it('restores the account snapshot on "Show my name", and re-anonymizing mints from the numbers in use', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    const anonymous = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    const named = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: setup.user,
    });
    expect(named.isAnonymous).toBe(false);

    const rows = await readMembershipRows({
      instanceProfileId: requireProfileId(instance),
      authUserId: setup.user.id,
    });
    for (const row of rows) {
      expect(row.isAnonymous).toBe(false);
      expect(row.email).toBe(setup.userEmail);
    }

    // The number is a display label, not a stable identifier: the freed
    // number was the only one in use on this profile, so the next mint
    // starts over and reuses it.
    const reAnonymous = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });
    expect(reAnonymous.name).toBe(anonymous.name);
  });

  it('restores the name the user edits on their profile, not a stale account snapshot', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: setup.user,
    });

    // A rename (updateUserProfile) writes profiles.name only; users.name
    // keeps the signup snapshot. "Show my name" must restore the edited name.
    const account = await db.query.users.findFirst({
      where: { authUserId: setup.user.id },
      columns: { profileId: true },
    });
    if (!account?.profileId) {
      throw new Error('Test user has no profile');
    }
    await db
      .update(profiles)
      .set({ name: 'Edited Display Name' })
      .where(eq(profiles.id, account.profileId));

    const named = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: setup.user,
    });
    expect(named.name).toBe('Edited Display Name');

    const rows = await readMembershipRows({
      instanceProfileId: requireProfileId(instance),
      authUserId: setup.user.id,
    });
    for (const row of rows) {
      expect(row.name).toBe('Edited Display Name');
    }
  });

  it('refuses the named choice for an unclaimed account', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;

    await expect(
      setProcessVisibility({
        input: { processInstanceId: instance.id, isAnonymous: false },
        user: { ...setup.user, is_anonymous: true },
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('redacts the proposal author in this process and restores them when named again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = requireProfileId(instance);

    // An individual author: the org-profile submitter can never be anonymous
    // (an org profile has no account behind it).
    const author = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instanceProfileId],
    });

    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: instance.id,
      proposalData: { title: `Visibility ${task.id}` },
      status: ProposalStatus.SUBMITTED,
    });

    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: author.user,
    });

    const redacted = await getProposal({
      profileId: proposal.profileId,
      user: setup.user,
    });
    expect(redacted.submittedBy.isAnonymous).toBe(true);
    expect(redacted.submittedBy.name).toBe(visibility.name);
    expect(redacted.submittedBy.slug).toBe('');
    expect(redacted.submittedBy.email).toBeNull();
    expect(redacted.submittedBy.avatarImage).toBeNull();

    await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: false },
      user: author.user,
    });

    const named = await getProposal({
      profileId: proposal.profileId,
      user: setup.user,
    });
    expect(named.submittedBy.isAnonymous).toBe(false);
    expect(named.submittedBy.slug).not.toBe('');
  });
});
