import { createPost } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  ProfileRelationshipType,
  activities,
  eventOutbox,
  posts,
  profileRelationships,
  users,
} from '@op/db/schema';
import { Events } from '@op/events';
import type { User } from '@op/supabase/lib';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/**
 * A project whose steward Admin posts updates, a person and an organization
 * that follow it, and a person who does not.
 */
export const seedFollowedProject = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const [{ project, steward }, follower, nonFollower, followingOrganization] =
    await Promise.all([
      testData.createProject(),
      testData.createUser(),
      testData.createUser(),
      testData.createStewardOrganization(),
    ]);

  const follow = async (sourceProfileId: string) => {
    await db.insert(profileRelationships).values({
      sourceProfileId,
      targetProfileId: project.profileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
    });
    onTestFinished(async () => {
      await unfollow(sourceProfileId);
    });
  };

  const unfollow = async (sourceProfileId: string) => {
    await db
      .delete(profileRelationships)
      .where(
        and(
          eq(profileRelationships.sourceProfileId, sourceProfileId),
          eq(profileRelationships.targetProfileId, project.profileId),
        ),
      );
  };

  const followerProfileId = await getPersonProfileId(follower);
  await follow(followerProfileId);
  await follow(followingOrganization.profileId);

  const postUpdate = async ({
    authUserId = steward.admin.id,
    content = `We planted the first trees ${task.id}`,
  }: { authUserId?: string; content?: string } = {}) => {
    const post = await createPost({
      content,
      attachmentIds: [],
      profileId: project.profileId,
      authUserId,
    });
    onTestFinished(async () => {
      await db.delete(posts).where(eq(posts.id, post.id));
    });
    const outboxRow = await getOutboxRow({ postId: post.id, onTestFinished });

    const event = {
      id: outboxRow.id,
      name: Events.projectUpdatePosted.name,
      data: Events.projectUpdatePosted.schema.parse(outboxRow.payload),
    };

    return { event, postId: post.id };
  };

  return {
    testData,
    project,
    steward,
    follower,
    followerProfileId,
    nonFollower,
    followingOrganization,
    follow,
    unfollow,
    postUpdate,
  };
};

export const getPersonProfileId = async (user: User): Promise<string> => {
  const [row] = await db
    .select({ profileId: users.profileId })
    .from(users)
    .where(eq(users.authUserId, user.id));
  if (!row?.profileId) {
    throw new Error(`Seed failed: ${user.id} has no profile`);
  }
  return row.profileId;
};

/** The outbox rows that a post wrote, deleted with their activities after the test. */
export const listOutboxRowsForPost = async ({
  postId,
  onTestFinished,
}: {
  postId: string;
  onTestFinished: OnTestFinished;
}) => {
  const rows = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${postId}`);

  onTestFinished(async () => {
    for (const row of rows) {
      await db.delete(activities).where(eq(activities.idempotencyKey, row.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, row.id));
    }
  });

  return rows;
};

const getOutboxRow = async ({
  postId,
  onTestFinished,
}: {
  postId: string;
  onTestFinished: OnTestFinished;
}) => {
  const [row] = await listOutboxRowsForPost({ postId, onTestFinished });
  if (!row) {
    throw new Error('Seed failed: no outbox row for the project update');
  }
  return row;
};
