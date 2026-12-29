import { InngestTestEngine } from '@inngest/test';
import {
  acceptProjectStewardships,
  addProjectStewards,
  listUndeliveredActivityNotifications,
  recordNotificationDeliveries,
  updateNotificationPreferences,
} from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { Events } from '@op/events';
import { describe, expect, it } from 'vitest';

import { listStewardEvents } from '../../../testing/projectSteward';
import { handleProjectStewardAsked } from './handleProjectStewardAsked';
import { sendProjectStewardAskedEmails } from './sendProjectStewardAskedEmails';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

/**
 * A steward Admin asks an organization to co-steward a project, and the ask's
 * in-app notifications exist. Returns the email request that follows.
 */
const seedNotifiedAsk = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const [{ project, steward }, asked, secondAdmin] = await Promise.all([
    testData.createProject(),
    testData.createStewardOrganization(),
    testData.createUser(),
  ]);
  await testData.addOrganizationMember({
    user: secondAdmin,
    organizationId: asked.organizationId,
    role: 'Admin',
  });

  await addProjectStewards({
    user: steward.admin,
    projectId: project.id,
    stewardProfileIds: [asked.profileId],
  });
  const [askedEvent] = await listStewardEvents({
    event: Events.projectStewardAsked,
    projectProfileId: project.profileId,
    onTestFinished,
  });
  if (!askedEvent) {
    throw new Error('Seed failed: no outbox row for the steward ask');
  }

  await new InngestTestEngine({
    function: handleProjectStewardAsked,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [askedEvent] });

  const emailRequest = {
    name: Events.projectStewardAskNotified.name,
    data: { ...askedEvent.data, askEventId: askedEvent.id },
  };

  return { project, steward, asked, secondAdmin, emailRequest };
};

const runStep = (
  stepId: string,
  emailRequest: Awaited<ReturnType<typeof seedNotifiedAsk>>['emailRequest'],
) =>
  new InngestTestEngine({
    function: sendProjectStewardAskedEmails,
  }).executeStep(stepId, { events: [emailRequest] });

describe.concurrent('sendProjectStewardAskedEmails', () => {
  it('emails each Admin of the asked organization, and not the asker or a Member', async ({
    task,
    onTestFinished,
  }) => {
    const { asked, secondAdmin, emailRequest } = await seedNotifiedAsk(
      task,
      onTestFinished,
    );

    const { result } = await runStep('get-pending-emails', emailRequest);

    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          authUserId: asked.admin.id,
          email: asked.admin.email,
        }),
        expect.objectContaining({
          authUserId: secondAdmin.id,
          email: secondAdmin.email,
        }),
      ]),
    );
    expect(result).toHaveLength(2);
  });

  it('does not email an Admin who turned off emails about relationship requests', async ({
    task,
    onTestFinished,
  }) => {
    const { asked, secondAdmin, emailRequest } = await seedNotifiedAsk(
      task,
      onTestFinished,
    );
    await updateNotificationPreferences({
      authUserId: secondAdmin.id,
      patch: { relationshipRequests: { email: false } },
    });

    const { result } = await runStep('get-email-recipients', emailRequest);

    expect(result).toEqual([
      expect.objectContaining({ authUserId: asked.admin.id }),
    ]);
  });

  it('does not email an Admin again once the email for the ask is recorded', async ({
    task,
    onTestFinished,
  }) => {
    const { asked, emailRequest } = await seedNotifiedAsk(task, onTestFinished);
    const undelivered = await listUndeliveredActivityNotifications({
      channel: 'email',
      idempotencyKey: emailRequest.data.askEventId,
    });
    await recordNotificationDeliveries(
      undelivered
        .filter(({ authUserId }) => authUserId === asked.admin.id)
        .map(({ id }) => ({
          notificationId: id,
          channel: 'email',
          status: 'sent',
        })),
    );

    const { result } = await runStep('get-pending-emails', emailRequest);

    expect(result).not.toContainEqual(
      expect.objectContaining({ authUserId: asked.admin.id }),
    );
  });

  it('sends nothing for an ask answered before the email runs', async ({
    task,
    onTestFinished,
  }) => {
    const { project, asked, emailRequest } = await seedNotifiedAsk(
      task,
      onTestFinished,
    );
    await acceptProjectStewardships({
      user: asked.admin,
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    const { result } = await new InngestTestEngine({
      function: sendProjectStewardAskedEmails,
    }).execute({ events: [emailRequest] });

    expect(result).toEqual({
      message: 'Steward ask is answered or gone; no email sent',
    });
  });
});
