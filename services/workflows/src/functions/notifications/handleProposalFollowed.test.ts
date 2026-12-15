import { InngestTestEngine } from '@inngest/test';
import {
  getCurrentProfileId,
  listNotifications,
  removeProfileRelationship,
} from '@op/common';
import { db } from '@op/db/client';
import { activities, eventOutbox, notifications } from '@op/db/schema';
import { Events } from '@op/events';
import { and, asc, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  followProposal,
  seedSubmittedProposal,
} from '../../../testing/proposalFollowed';
import { handleProposalFollowed } from './handleProposalFollowed';

type FollowedEvent = Awaited<ReturnType<typeof followProposal>>;

const run = (event: FollowedEvent) =>
  new InngestTestEngine({ function: handleProposalFollowed }).execute({
    events: [event],
  });

const rowsFor = (authUserId: string) =>
  db
    .select({
      actorId: activities.actorId,
      category: notifications.category,
      snapshot: activities.snapshot,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(notifications.authUserId, authUserId));

describe.concurrent('handleProposalFollowed', () => {
  it('tells the submitter who followed their proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const event = await followProposal({
      authUserId: admin.id,
      proposalProfileId: proposal.profileId,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: '1 follow notification(s) recorded' });
    expect(await rowsFor(author.authUserId)).toEqual([
      {
        actorId: await getCurrentProfileId(admin.id),
        category: 'thingsYouFollow',
        snapshot: {
          followerName: expect.any(String),
          proposalTitle: `Shade Trees ${task.id}`,
          decisionSlug: expect.any(String),
          proposalProfileId: proposal.profileId,
        },
      },
    ]);
    expect(await rowsFor(admin.id)).toEqual([]);
  });

  it('records a follow from an event sent before the event carried the relationship id', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const {
      data: { relationshipId: _relationshipId, ...data },
      ...event
    } = await followProposal({
      authUserId: admin.id,
      proposalProfileId: proposal.profileId,
    });

    const { result } = await run({ ...event, data });

    expect(result).toEqual({ message: '1 follow notification(s) recorded' });
    expect(await rowsFor(author.authUserId)).toHaveLength(1);
  });

  it('writes the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const event = await followProposal({
      authUserId: admin.id,
      proposalProfileId: proposal.profileId,
    });

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 follow notification(s) recorded' });
    expect(await rowsFor(author.authUserId)).toHaveLength(1);
  });

  it('tells nobody when the submitter follows their own proposal', async ({
    task,
    onTestFinished,
  }) => {
    const { author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const event = await followProposal({
      authUserId: author.authUserId,
      proposalProfileId: proposal.profileId,
    });

    await run(event);

    expect(await rowsFor(author.authUserId)).toEqual([]);
  });

  it('hides the notification once the follower unfollows', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const event = await followProposal({
      authUserId: admin.id,
      proposalProfileId: proposal.profileId,
    });
    await run(event);
    expect(
      (await listNotifications({ authUserId: author.authUserId })).items,
    ).toHaveLength(1);

    await removeProfileRelationship({
      targetProfileId: proposal.profileId,
      relationshipType: 'following',
      authUserId: admin.id,
    });

    expect(
      (await listNotifications({ authUserId: author.authUserId })).items,
    ).toEqual([]);
  });

  it('records one follow when the relay runs after a follow, an unfollow and a follow', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, author, proposal } = await seedSubmittedProposal(
      task,
      onTestFinished,
    );
    const target = {
      authUserId: admin.id,
      proposalProfileId: proposal.profileId,
    };
    await followProposal(target);
    await removeProfileRelationship({
      targetProfileId: proposal.profileId,
      relationshipType: 'following',
      authUserId: admin.id,
    });
    await followProposal(target);
    const outboxRows = await db
      .select()
      .from(eventOutbox)
      .where(
        and(
          eq(eventOutbox.eventName, Events.proposalFollowed.name),
          sql`${eventOutbox.payload}->>'proposalProfileId' = ${proposal.profileId}`,
        ),
      )
      .orderBy(asc(eventOutbox.createdAt));
    expect(outboxRows).toHaveLength(2);

    for (const row of outboxRows) {
      await run({
        id: row.id,
        name: Events.proposalFollowed.name,
        data: Events.proposalFollowed.schema.parse(row.payload),
      });
    }

    expect(await rowsFor(author.authUserId)).toHaveLength(1);
  });
});
