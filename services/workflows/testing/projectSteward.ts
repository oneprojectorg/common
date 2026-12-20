import { addProjectStewards } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox, notifications } from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq, sql } from 'drizzle-orm';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

type StewardEvent =
  | typeof Events.projectStewardAsked
  | typeof Events.projectStewardAccepted
  | typeof Events.projectStewardDeclined;

/**
 * A project with two accepted stewards (the creator's organization and a
 * co-steward) that asks a third organization to co-steward it. The Admin of
 * the asked organization is an Admin of the creator's organization too.
 */
export const seedStewardAsk = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const [{ project, steward }, asked] = await Promise.all([
    testData.createProject(),
    testData.createStewardOrganization(),
  ]);
  const coSteward = await testData.addSteward({ project });
  await testData.addOrganizationMember({
    user: asked.admin,
    organizationId: steward.organizationId,
    role: 'Admin',
  });

  await addProjectStewards({
    user: coSteward.admin,
    projectId: project.id,
    stewardProfileIds: [asked.profileId],
  });

  return { testData, project, steward, coSteward, asked };
};

/**
 * The outbox rows of one steward event on a project, as Inngest events. The
 * rows and their activities are deleted after the test.
 */
export const listStewardEvents = async <E extends StewardEvent>({
  event,
  projectProfileId,
  onTestFinished,
}: {
  event: E;
  projectProfileId: string;
  onTestFinished: OnTestFinished;
}) => {
  const rows = await db
    .select()
    .from(eventOutbox)
    .where(
      and(
        eq(eventOutbox.eventName, event.name),
        sql`${eventOutbox.payload}->>'projectProfileId' = ${projectProfileId}`,
      ),
    );

  onTestFinished(async () => {
    for (const row of rows) {
      await db.delete(activities).where(eq(activities.idempotencyKey, row.id));
      await db.delete(eventOutbox).where(eq(eventOutbox.id, row.id));
    }
  });

  return rows.map((row) => ({
    id: row.id,
    name: event.name,
    data: event.schema.parse(row.payload),
  }));
};

/** The category and action flag of each notification one event fanned out. */
export const listEventNotifications = (idempotencyKey: string) =>
  db
    .select({
      authUserId: notifications.authUserId,
      category: notifications.category,
      actionRequired: notifications.actionRequired,
    })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(eq(activities.idempotencyKey, idempotencyKey));
