import { TestDecisionsDataManager } from '@op/common/testing';
import { and, db, eq, inArray } from '@op/db/client';
import {
  ProcessStatus,
  accessZones,
  profileUserPermissionsOnAccessZones,
  profileUsers,
} from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { setProfileUserPermissions } from '../access/setProfileUserPermissions';
import { backfillInstancePhaseInvites } from './backfillPhaseInvites';
import { decisionPermission } from './permissions';
import { listPhases } from './phaseHelpers';

const { READ } = permission;
const { SUBMIT_PROPOSALS } = decisionPermission;

const addDirectMember = async ({
  profileId,
  authUserId,
  decisions,
}: {
  profileId: string;
  authUserId: string;
  decisions: number;
}) => {
  const [member] = await db
    .insert(profileUsers)
    .values({ profileId, authUserId })
    .returning({ id: profileUsers.id });
  if (!member) {
    throw new Error('Failed to add the member');
  }
  await db.transaction((tx) =>
    setProfileUserPermissions({
      tx,
      profileUserId: member.id,
      permissions: { decisions },
    }),
  );
};

const readPhaseMembers = (phaseProfileIds: string[]) =>
  db
    .select({
      profileId: profileUsers.profileId,
      authUserId: profileUsers.authUserId,
      decisions: profileUserPermissionsOnAccessZones.permission,
    })
    .from(profileUsers)
    .leftJoin(
      profileUserPermissionsOnAccessZones,
      eq(profileUserPermissionsOnAccessZones.profileUserId, profileUsers.id),
    )
    .leftJoin(
      accessZones,
      and(
        eq(accessZones.id, profileUserPermissionsOnAccessZones.accessZoneId),
        eq(accessZones.name, 'decisions'),
      ),
    )
    .where(inArray(profileUsers.profileId, phaseProfileIds));

describe.concurrent('backfillInstancePhaseInvites', () => {
  it('given a decision with an admin, a role member, a view-only member and a member already on the first phase, when the backfill runs, then the role member gets the first phase with their submit action, the view-only member gets read on the last phase, the existing phase bits stay, the admin gets nothing, and a second run adds nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      status: ProcessStatus.PUBLISHED,
      grantAccess: true,
    });
    const { instance, profileId: decisionProfileId } = setup.instance;
    const [submissionPhase, finalPhase] = await listPhases({
      db,
      processInstanceId: instance.id,
    });
    if (!submissionPhase || !finalPhase) {
      throw new Error('Expected the two phases of the test schema');
    }
    const phaseProfileIds = [submissionPhase.profileId, finalPhase.profileId];

    const roleMember = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [decisionProfileId],
    });
    const alreadyOnPhase = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [decisionProfileId],
    });
    await addDirectMember({
      profileId: submissionPhase.profileId,
      authUserId: alreadyOnPhase.authUserId,
      decisions: READ,
    });
    const viewer = await testData.createMemberUser({
      organization: setup.organization,
    });
    await addDirectMember({
      profileId: decisionProfileId,
      authUserId: viewer.authUserId,
      decisions: READ,
    });

    const dryRun = await backfillInstancePhaseInvites({
      instanceId: instance.id,
      dryRun: true,
    });
    const afterDryRun = await readPhaseMembers(phaseProfileIds);
    const firstRun = await backfillInstancePhaseInvites({
      instanceId: instance.id,
      dryRun: false,
    });
    const afterFirstRun = await readPhaseMembers(phaseProfileIds);
    const secondRun = await backfillInstancePhaseInvites({
      instanceId: instance.id,
      dryRun: false,
    });
    const afterSecondRun = await readPhaseMembers(phaseProfileIds);

    const counts = {
      members: 3,
      admins: 1,
      invitesAdded: 1,
      viewOnlyInvites: 1,
      skipped: 1,
    };
    expect(dryRun).toMatchObject(counts);
    expect(firstRun).toMatchObject(counts);
    expect(afterDryRun).toEqual([
      {
        profileId: submissionPhase.profileId,
        authUserId: alreadyOnPhase.authUserId,
        decisions: READ,
      },
    ]);
    expect(afterFirstRun).toEqual(
      expect.arrayContaining([
        {
          profileId: submissionPhase.profileId,
          authUserId: alreadyOnPhase.authUserId,
          decisions: READ,
        },
        {
          profileId: submissionPhase.profileId,
          authUserId: roleMember.authUserId,
          decisions: READ | SUBMIT_PROPOSALS,
        },
        {
          profileId: finalPhase.profileId,
          authUserId: viewer.authUserId,
          decisions: READ,
        },
      ]),
    );
    expect(afterFirstRun).toHaveLength(3);
    expect(secondRun).toMatchObject({
      invitesAdded: 0,
      viewOnlyInvites: 0,
      skipped: 3,
    });
    expect(afterSecondRun).toHaveLength(3);
    expect(afterSecondRun).toEqual(expect.arrayContaining(afterFirstRun));
  });
});
