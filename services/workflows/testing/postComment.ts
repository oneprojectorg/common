import { createPost, createPostInOrganization } from '@op/common';
import {
  TestDecisionsDataManager,
  TestOrganizationDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox, posts } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

export const replyTo = async ({
  parentPostId,
  authUserId,
  authorProfileId,
  content,
  onTestFinished,
}: {
  parentPostId: string;
  authUserId: string;
  /** The steward organization a reply on a project is posted as. */
  authorProfileId?: string;
  content: string;
  onTestFinished: OnTestFinished;
}) => {
  const post = await createPost({
    content,
    attachmentIds: [],
    parentPostId,
    authUserId,
    authorProfileId,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the reply');
  }

  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
    await db.delete(posts).where(eq(posts.id, post.id));
  });

  const event = {
    id: outboxRow.id,
    name: Events.commentPosted.name,
    data: Events.commentPosted.schema.parse(outboxRow.payload),
  };

  return { event, postId: post.id };
};

export const seedDecisionUpdate = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const member = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const parent = await createPost({
    content: `We are planting trees on Saturday ${task.id}`,
    attachmentIds: [],
    profileId: setup.instance.profileId,
    authUserId: setup.user.id,
  });
  onTestFinished(async () => {
    await db.delete(posts).where(eq(posts.id, parent.id));
  });

  return { author: setup.user, member, parentPostId: parent.id };
};

export const seedOrganizationPost = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestOrganizationDataManager(task.id, onTestFinished);
  const { organization, adminUser, memberUsers } =
    await testData.createOrganization({ users: { admin: 1, member: 1 } });
  const member = memberUsers[0];
  if (!member) {
    throw new Error('Seed failed: no member user');
  }

  const { data } = await supabaseTestAdminClient.auth.admin.getUserById(
    adminUser.authUserId,
  );
  if (!data.user) {
    throw new Error('Seed failed: no auth user for the admin');
  }
  const { result: parent } = await createPostInOrganization({
    id: organization.id,
    content: `Volunteers wanted ${task.id}`,
    user: data.user,
  });
  onTestFinished(async () => {
    await db.delete(posts).where(eq(posts.id, parent.id));
  });

  return { admin: adminUser, member, parentPostId: parent.id };
};
