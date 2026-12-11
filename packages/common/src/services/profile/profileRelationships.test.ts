import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
} from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProfileRelationshipType,
  eventOutbox,
  profileRelationships,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import * as outbox from '../notifications/writeOutboxEvent';
import { addRelationship, removeRelationship } from './profileRelationships';

describe('addRelationship', () => {
  it('stores neither the follow nor its event when the transaction fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Followable proposal' },
    });
    const { writeOutboxEvent } = outbox;
    // The row is written, then the transaction fails, so both must roll back.
    const writeSpy = vi
      .spyOn(outbox, 'writeOutboxEvent')
      .mockImplementationOnce(async (input) => {
        await writeOutboxEvent(input);
        throw new Error('outbox unavailable');
      });
    onTestFinished(() => writeSpy.mockRestore());

    await expect(
      addRelationship({
        targetProfileId: proposal.profileId,
        relationshipType: ProfileRelationshipType.FOLLOWING,
        authUserId: setup.user.id,
      }),
    ).rejects.toThrow('outbox unavailable');

    expect(
      await db
        .select({ id: profileRelationships.id })
        .from(profileRelationships)
        .where(eq(profileRelationships.targetProfileId, proposal.profileId)),
    ).toEqual([]);
    expect(
      await db
        .select({ id: eventOutbox.id })
        .from(eventOutbox)
        .where(
          and(
            eq(eventOutbox.eventName, Events.proposalFollowed.name),
            sql`${eventOutbox.payload}->>'proposalProfileId' = ${proposal.profileId}`,
          ),
        ),
    ).toEqual([]);
  });
});

describe.concurrent('addRelationship, for a follow of a person or an org', () => {
  const followedPayloads = (followedProfileId: string) =>
    db
      .select({ payload: eventOutbox.payload })
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.profileFollowed.name),
          sql`${eventOutbox.payload}->>'followedProfileId' = ${followedProfileId}`,
        ),
      )
      .then((rows) => rows.map(({ payload }) => payload));

  it('writes one event for a first follow of a person, and none for a repeat', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();
    const follow = () =>
      addRelationship({
        targetProfileId: followed.userProfileId,
        relationshipType: ProfileRelationshipType.FOLLOWING,
        authUserId: follower.authUserId,
      });

    const { sourceProfileId } = await follow();
    await follow();

    expect(await followedPayloads(followed.userProfileId)).toEqual([
      {
        followerProfileId: sourceProfileId,
        followedProfileId: followed.userProfileId,
        relationshipId: expect.any(String),
      },
    ]);
  });

  it('writes an event for a follow of an org', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile } = await testData.createProfile({ users: { admin: 1 } });
    const follower = await testData.createStandaloneUser();

    const { sourceProfileId } = await addRelationship({
      targetProfileId: profile.id,
      relationshipType: ProfileRelationshipType.FOLLOWING,
      authUserId: follower.authUserId,
    });

    expect(await followedPayloads(profile.id)).toEqual([
      {
        followerProfileId: sourceProfileId,
        followedProfileId: profile.id,
        relationshipId: expect.any(String),
      },
    ]);
  });

  it('writes no event for a like of a person', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const follower = await testData.createStandaloneUser();
    const followed = await testData.createStandaloneUser();

    await addRelationship({
      targetProfileId: followed.userProfileId,
      relationshipType: ProfileRelationshipType.LIKES,
      authUserId: follower.authUserId,
    });

    expect(await followedPayloads(followed.userProfileId)).toEqual([]);
  });

  it('writes no event for a follow of a decision', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const decisionProfileId = setup.instance.profileId;

    await addRelationship({
      targetProfileId: decisionProfileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
      authUserId: setup.user.id,
    });

    expect(await followedPayloads(decisionProfileId)).toEqual([]);
  });
});

describe('removeRelationship', () => {
  it('returns the follow it deletes, which the bell rows still name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const author = await testData.createMemberUser({
      organization: setup.organization,
      instanceProfileIds: [setup.instance.profileId],
    });
    const proposal = await testData.createProposal({
      userEmail: author.email,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Unfollowed proposal' },
    });
    await addRelationship({
      targetProfileId: proposal.profileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
      authUserId: setup.user.id,
    });
    const follows = await db
      .select({ id: profileRelationships.id })
      .from(profileRelationships)
      .where(eq(profileRelationships.targetProfileId, proposal.profileId));

    const result = await removeRelationship({
      targetProfileId: proposal.profileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
      authUserId: setup.user.id,
    });

    expect(result.removedIds).toEqual(follows.map((follow) => follow.id));
    expect(follows).toHaveLength(1);
  });
});
