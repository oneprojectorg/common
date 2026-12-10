import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { users } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  filterByNotificationPreference,
  getNotificationPreferences,
  updateNotificationPreferences,
} from './notificationPreferences';

const allOn = {
  proposalsAndComments: { email: true, sms: true, inApp: true },
  thingsYouFollow: { email: true, sms: true, inApp: true },
  processUpdates: { email: true, sms: true, inApp: true },
  relationshipRequests: { email: true, sms: true, inApp: true },
};

const readStoredPreferences = async (authUserId: string) => {
  const [row] = await db
    .select({ notificationPreferences: users.notificationPreferences })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .limit(1);
  return row?.notificationPreferences;
};

describe.concurrent('notificationPreferences', () => {
  it('given a member who never saved a preference, when they read, then the row holds nothing and every channel resolves to on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(getNotificationPreferences({ authUserId })).resolves.toEqual(
      allOn,
    );
    await expect(readStoredPreferences(authUserId)).resolves.toBeNull();
  });

  it('given a member turns one channel off, when the row is read back, then it stores only that channel', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    const resolved = await updateNotificationPreferences({
      authUserId,
      patch: { processUpdates: { sms: false } },
    });

    expect(resolved).toEqual({
      ...allOn,
      processUpdates: { email: true, sms: false, inApp: true },
    });
    await expect(readStoredPreferences(authUserId)).resolves.toEqual({
      processUpdates: { sms: false },
    });
  });

  it('given a member turns the in-app channel off, when the row is read back, then it stores only that channel', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    const resolved = await updateNotificationPreferences({
      authUserId,
      patch: { processUpdates: { inApp: false } },
    });

    expect(resolved).toEqual({
      ...allOn,
      processUpdates: { email: true, sms: true, inApp: false },
    });
    await expect(readStoredPreferences(authUserId)).resolves.toEqual({
      processUpdates: { inApp: false },
    });
  });

  it('given a channel is off, when the member turns it back on, then the row stores an explicit on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await updateNotificationPreferences({
      authUserId,
      patch: { thingsYouFollow: { email: false } },
    });
    const resolved = await updateNotificationPreferences({
      authUserId,
      patch: { thingsYouFollow: { email: true } },
    });

    expect(resolved).toEqual(allOn);
    await expect(readStoredPreferences(authUserId)).resolves.toEqual({
      thingsYouFollow: { email: true },
    });
  });

  it('given saved preferences, when a later patch touches other categories, then the earlier ones survive the merge', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await updateNotificationPreferences({
      authUserId,
      patch: { proposalsAndComments: { sms: false } },
    });
    await updateNotificationPreferences({
      authUserId,
      patch: { relationshipRequests: { email: false, sms: false } },
    });
    const resolved = await updateNotificationPreferences({
      authUserId,
      patch: { proposalsAndComments: { email: false } },
    });

    expect(resolved).toEqual({
      ...allOn,
      proposalsAndComments: { email: false, sms: false, inApp: true },
      relationshipRequests: { email: false, sms: false, inApp: true },
    });
    await expect(readStoredPreferences(authUserId)).resolves.toEqual({
      proposalsAndComments: { email: false, sms: false },
      relationshipRequests: { email: false, sms: false },
    });
    await expect(getNotificationPreferences({ authUserId })).resolves.toEqual(
      resolved,
    );
  });

  it('given two updates for the same member run at the same time, when both finish, then the row holds both changes', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await Promise.all([
      updateNotificationPreferences({
        authUserId,
        patch: { proposalsAndComments: { sms: false } },
      }),
      updateNotificationPreferences({
        authUserId,
        patch: { thingsYouFollow: { email: false } },
      }),
    ]);

    await expect(readStoredPreferences(authUserId)).resolves.toEqual({
      proposalsAndComments: { sms: false },
      thingsYouFollow: { email: false },
    });
    await expect(getNotificationPreferences({ authUserId })).resolves.toEqual({
      ...allOn,
      proposalsAndComments: { email: true, sms: false, inApp: true },
      thingsYouFollow: { email: false, sms: true, inApp: true },
    });
  });

  it('given a patch that names a category with no channels, when it is saved, then the row stays empty', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    const resolved = await updateNotificationPreferences({
      authUserId,
      patch: { processUpdates: {} },
    });

    expect(resolved).toEqual(allOn);
    await expect(readStoredPreferences(authUserId)).resolves.toEqual({});
  });

  it('given two members, when one turns a channel off, then the other still reads every channel on', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const first = await testData.createStandaloneUser();
    const second = await testData.createStandaloneUser();

    await updateNotificationPreferences({
      authUserId: first.authUserId,
      patch: { processUpdates: { email: false } },
    });

    await expect(
      getNotificationPreferences({ authUserId: second.authUserId }),
    ).resolves.toEqual(allOn);
    await expect(readStoredPreferences(second.authUserId)).resolves.toBeNull();
  });

  it('given an auth user id with no user row, when preferences are read, then the call fails as not found', async () => {
    await expect(
      getNotificationPreferences({ authUserId: randomUUID() }),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('given an auth user id with no user row, when preferences are updated, then the call fails as not found and no row is written', async () => {
    const authUserId = randomUUID();

    await expect(
      updateNotificationPreferences({
        authUserId,
        patch: { processUpdates: { sms: false } },
      }),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(readStoredPreferences(authUserId)).resolves.toBeUndefined();
  });
});

describe.concurrent('filterByNotificationPreference', () => {
  it('given members with no saved preferences, when a send filters, then everyone stays', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const first = await testData.createStandaloneUser();
    const second = await testData.createStandaloneUser();
    const recipients = [
      { authUserId: first.authUserId, email: 'a@example.org' },
      { authUserId: second.authUserId, email: 'b@example.org' },
    ];

    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'proposalsAndComments',
        channel: 'email',
      }),
    ).resolves.toEqual(recipients);
  });

  it('given a member turned a category channel off, when that category sends, then only they are dropped', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const optedOut = await testData.createStandaloneUser();
    const kept = await testData.createStandaloneUser();
    await updateNotificationPreferences({
      authUserId: optedOut.authUserId,
      patch: { proposalsAndComments: { email: false } },
    });
    const recipients = [
      { authUserId: optedOut.authUserId },
      { authUserId: kept.authUserId },
    ];

    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'proposalsAndComments',
        channel: 'email',
      }),
    ).resolves.toEqual([{ authUserId: kept.authUserId }]);

    // The same member still hears from the categories they left on.
    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'processUpdates',
        channel: 'email',
      }),
    ).resolves.toEqual(recipients);
  });

  it('given a member turned the in-app channel off, when the in-app channel filters, then only they are dropped', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const optedOut = await testData.createStandaloneUser();
    const kept = await testData.createStandaloneUser();
    await updateNotificationPreferences({
      authUserId: optedOut.authUserId,
      patch: { proposalsAndComments: { inApp: false } },
    });
    const recipients = [
      { authUserId: optedOut.authUserId },
      { authUserId: kept.authUserId },
    ];

    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'proposalsAndComments',
        channel: 'inApp',
      }),
    ).resolves.toEqual([{ authUserId: kept.authUserId }]);
    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'proposalsAndComments',
        channel: 'email',
      }),
    ).resolves.toEqual(recipients);
  });

  it('given a recipient without a users row, when a send filters, then they keep the default and stay', async () => {
    const recipients = [{ authUserId: randomUUID() }];

    await expect(
      filterByNotificationPreference({
        recipients,
        category: 'processUpdates',
        channel: 'email',
      }),
    ).resolves.toEqual(recipients);
  });

  it('given no recipients, when a send filters, then no query is needed and nothing returns', async () => {
    await expect(
      filterByNotificationPreference({
        recipients: [],
        category: 'thingsYouFollow',
        channel: 'sms',
      }),
    ).resolves.toEqual([]);
  });
});
