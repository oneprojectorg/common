import {
  decisionPermission,
  getEligibleReviewerProfileIds,
  getProfileIdsWithDecisionPermission,
  revertPhase,
} from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { db, inArray } from '@op/db/client';
import {
  ProcessStatus,
  accessRolePermissionsOnAccessZones,
  accessRoles,
  profileUserToAccessRoles,
} from '@op/db/schema';
import { permission } from 'access-zones';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  joinDecision,
  setupInviteePhase,
} from '../../../test/helpers/phaseInviteeTestUtils';

/** The decisions bit each role of the decision adds to read. */
const ROLE_BITS = {
  Voter: decisionPermission.VOTE,
  Reviewer: decisionPermission.REVIEW,
  Submitter: decisionPermission.SUBMIT_PROPOSALS,
  Developer: decisionPermission.DEVELOP_PROPOSALS,
  Manager: permission.ADMIN,
} as const;
type RoleName = keyof typeof ROLE_BITS;
const ROLE_NAMES: RoleName[] = [
  'Voter',
  'Reviewer',
  'Submitter',
  'Developer',
  'Manager',
];
const MEMBER_COUNT = 4;

describe('holders of a decision permission with no invitees', () => {
  it(
    'lists the same holders whether or not the current phase counts',
    { timeout: 120_000 },
    async ({ task, onTestFinished }) => {
      const { phase, adminCaller, decisionProfileId, addPhase } =
        await setupInviteePhase(task, onTestFinished, 'voting');
      await addPhase('review', 1);
      const instanceId = phase.processInstanceId;
      await adminCaller.decision.updateDecisionInstance({
        instanceId,
        status: ProcessStatus.PUBLISHED,
      });

      const zone = await db.query.accessZones.findFirst({
        where: { name: 'decisions' },
        columns: { id: true },
      });
      if (!zone) {
        throw new Error('The decisions zone is not seeded');
      }
      const roles = await db
        .insert(accessRoles)
        .values(
          ROLE_NAMES.map((name) => ({ name, profileId: decisionProfileId })),
        )
        .returning({ id: accessRoles.id, name: accessRoles.name });
      const roleIdOf = (name: RoleName) => {
        const role = roles.find((created) => created.name === name);
        if (!role) {
          throw new Error(`No role ${name}`);
        }
        return role.id;
      };
      await db.insert(accessRolePermissionsOnAccessZones).values(
        ROLE_NAMES.map((name) => ({
          accessRoleId: roleIdOf(name),
          accessZoneId: zone.id,
          permission: permission.READ | ROLE_BITS[name],
        })),
      );

      const accounts = new TestProfileUserDataManager(task.id, onTestFinished);
      const members = await Promise.all(
        Array.from({ length: MEMBER_COUNT }, () =>
          accounts.createMemberWithoutRole({ profileId: decisionProfileId }),
        ),
      );

      const loadHolders = (phase?: null) =>
        Promise.all(
          ROLE_NAMES.map(async (name) =>
            (
              await getProfileIdsWithDecisionPermission({
                decisionProfileId,
                permission: ROLE_BITS[name],
                phase,
              })
            ).sort(),
          ),
        );

      await fc.assert(
        fc.asyncProperty(
          fc.array(fc.subarray(ROLE_NAMES), {
            minLength: MEMBER_COUNT,
            maxLength: MEMBER_COUNT,
          }),
          async (held) => {
            await db.delete(profileUserToAccessRoles).where(
              inArray(
                profileUserToAccessRoles.profileUserId,
                members.map(({ profileUserId }) => profileUserId),
              ),
            );
            const assigned = members.flatMap(({ profileUserId }, index) =>
              (held[index] ?? []).map((name) => ({
                profileUserId,
                accessRoleId: roleIdOf(name),
              })),
            );
            if (assigned.length > 0) {
              await db.insert(profileUserToAccessRoles).values(assigned);
            }

            const withoutPhase = await loadHolders(null);
            // Each member is listed for the bits of the roles they hold.
            expect(
              withoutPhase.map((listed) =>
                members
                  .filter(({ userProfileId }) => listed.includes(userProfileId))
                  .map(({ userProfileId }) => userProfileId),
              ),
            ).toEqual(
              ROLE_NAMES.map((name) =>
                members
                  .filter((_, index) => held[index]?.includes(name))
                  .map(({ userProfileId }) => userProfileId),
              ),
            );
            expect(await loadHolders()).toEqual(withoutPhase);

            await adminCaller.decision.transitionFromPhase({ instanceId });
            try {
              expect(await loadHolders()).toEqual(withoutPhase);
              expect(await loadHolders(null)).toEqual(withoutPhase);
            } finally {
              // Each run starts on the first phase.
              await revertPhase({ instanceId });
            }
          },
        ),
        // Four members by five roles: 20 runs put each role on and off each member.
        { numRuns: 20 },
      );
    },
  );
});

describe('eligible reviewers of a named phase', () => {
  it('counts the invitees of that phase, not of the current one', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId, addPhase, createAccount } =
      await setupInviteePhase(task, onTestFinished, 'review');
    const later = await addPhase('review', 1);
    const processInstanceId = phase.processInstanceId;
    await adminCaller.decision.updateDecisionInstance({
      instanceId: processInstanceId,
      status: ProcessStatus.PUBLISHED,
    });

    const invite = async (phaseId: string) => {
      const account = await createAccount();
      await adminCaller.decision.addPhaseInvitee({
        phaseId,
        email: account.email,
      });
      await adminCaller.decision.sendPhaseInvites({ phaseId });
      await joinDecision({ decisionProfileId, email: account.email });
      const person = await db.query.users.findFirst({
        where: { authUserId: account.authUserId },
        columns: { profileId: true },
      });
      return person?.profileId;
    };
    const currentReviewer = await invite(phase.id);
    const laterReviewer = await invite(later.id);

    const ofCurrent = await getEligibleReviewerProfileIds({
      decisionProfileId,
    });
    const ofLater = await getEligibleReviewerProfileIds({
      decisionProfileId,
      phase: { processInstanceId, phaseId: later.slug },
    });

    expect(ofCurrent).toContain(currentReviewer);
    expect(ofCurrent).not.toContain(laterReviewer);
    expect(ofLater).toContain(laterReviewer);
    expect(ofLater).not.toContain(currentReviewer);
  });
});

describe('holders of a decision permission on an open phase', () => {
  it('lists every member of the decision for the action of an open current phase, and never the public', async ({
    task,
    onTestFinished,
  }) => {
    const { phase, adminCaller, decisionProfileId } = await setupInviteePhase(
      task,
      onTestFinished,
      'voting',
    );
    await new TestDecisionsDataManager(
      task.id,
      onTestFinished,
    ).makeDecisionPublic(decisionProfileId, permission.READ);
    const accounts = new TestProfileUserDataManager(task.id, onTestFinished);
    const withoutRole = await Promise.all(
      Array.from({ length: 2 }, () =>
        accounts.createMemberWithoutRole({ profileId: decisionProfileId }),
      ),
    );
    const loadHolders = async (bit: number, counted?: null) =>
      (
        await getProfileIdsWithDecisionPermission({
          decisionProfileId,
          permission: bit,
          phase: counted,
        })
      ).sort();

    const memberships = await db.query.profileUsers.findMany({
      where: { profileId: decisionProfileId },
      columns: { authUserId: true },
    });
    const authUserIds = memberships.map(({ authUserId }) => authUserId);
    expect(authUserIds).toContain(GLOBAL_USER_PUBLIC);
    const people = await db.query.users.findMany({
      where: {
        authUserId: {
          in: authUserIds.filter((id) => id !== GLOBAL_USER_PUBLIC),
        },
      },
      columns: { profileId: true },
    });
    const memberProfileIds = people
      .flatMap(({ profileId }) => (profileId ? [profileId] : []))
      .sort();
    expect(memberProfileIds).toEqual(
      expect.arrayContaining(
        withoutRole.map(({ userProfileId }) => userProfileId),
      ),
    );

    const votersBefore = await loadHolders(decisionPermission.VOTE);
    const reviewersBefore = await loadHolders(decisionPermission.REVIEW);
    for (const { userProfileId } of withoutRole) {
      expect(votersBefore).not.toContain(userProfileId);
    }

    await adminCaller.decision.updatePhase({
      phaseId: phase.id,
      data: { inviteOnly: false },
    });

    expect(await loadHolders(decisionPermission.VOTE)).toEqual(
      memberProfileIds,
    );
    expect(await loadHolders(decisionPermission.VOTE, null)).toEqual(
      votersBefore,
    );
    expect(await loadHolders(decisionPermission.REVIEW)).toEqual(
      reviewersBefore,
    );
  });
});
