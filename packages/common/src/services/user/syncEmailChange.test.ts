import { cache } from '@op/cache';
import {
  TestOrganizationDataManager,
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { allowList, users } from '@op/db/schema';
import { db } from '@op/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  getAllowListUser,
  getNetworkMembership,
  getUserByAuthId,
} from './index';
import { syncEmailChange } from './syncEmailChange';

async function changeEmail(authUserId: string, email: string) {
  const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
    authUserId,
    { email, email_confirm: true },
  );
  if (error) {
    throw new Error(`Failed to change the auth email: ${error.message}`);
  }
  await syncEmailChange({ authUserId, email });
}

async function readUserEmail(authUserId: string) {
  const [row] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.authUserId, authUserId));
  return row?.email;
}

describe.concurrent('syncEmailChange', () => {
  it('given an allow-listed user, when their email change is synced, then the allow list holds the new email and not the old one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    expect(await getAllowListUser({ email: oldEmail })).toBeDefined();

    await changeEmail(authUserId, newEmail);

    expect(await getAllowListUser({ email: newEmail })).toBeDefined();
    expect(await getAllowListUser({ email: oldEmail })).toBeUndefined();
  });

  it('given an allow-list entry for an organization, when the email change is synced, then the entry keeps its organization and metadata', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const orgData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organization } = await orgData.createOrganization();
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    await db.insert(allowList).values({
      email: oldEmail.toLowerCase(),
      organizationId: organization.id,
      metadata: { roleId: 'role-for-test' },
    });

    await changeEmail(authUserId, newEmail);

    const rows = await db
      .select()
      .from(allowList)
      .where(eq(allowList.email, newEmail.toLowerCase()));

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          organizationId: organization.id,
          metadata: { roleId: 'role-for-test' },
        }),
      ]),
    );
  });

  it('given the new email already has the same allow-list entry, when the email change is synced, then it keeps one entry and the old email leaves the allow list', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const orgData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { organization } = await orgData.createOrganization();
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    await db.insert(allowList).values([
      { email: oldEmail.toLowerCase(), organizationId: organization.id },
      { email: newEmail.toLowerCase(), organizationId: organization.id },
    ]);

    await changeEmail(authUserId, newEmail);

    const newRows = await db
      .select()
      .from(allowList)
      .where(eq(allowList.email, newEmail.toLowerCase()));
    const oldRows = await db
      .select()
      .from(allowList)
      .where(eq(allowList.email, oldEmail.toLowerCase()));

    expect(
      newRows.filter((row) => row.organizationId === organization.id),
    ).toHaveLength(1);
    expect(oldRows).toEqual([]);
  });

  it('given a user, when their email change is synced, then the users row carries the new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    await changeEmail(authUserId, newEmail);

    expect(await readUserEmail(authUserId)).toBe(newEmail.toLowerCase());
  });

  it('given a stale users row holds the new email, when the email change is synced, then the stale row lets go of it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const staleUser = await testData.createStandaloneUser();
    const changingUser = await testData.createStandaloneUser();
    const freedEmail = testData.reserveEmail();
    testData.trackAllowListEmail(freedEmail);

    // An email change before this sync existed left users.email behind.
    await db
      .update(users)
      .set({ email: freedEmail.toLowerCase() })
      .where(eq(users.authUserId, staleUser.authUserId));

    await changeEmail(changingUser.authUserId, freedEmail);

    expect(await readUserEmail(changingUser.authUserId)).toBe(
      freedEmail.toLowerCase(),
    );
    expect(await readUserEmail(staleUser.authUserId)).toBeNull();
  });

  it('given a cached network membership for the old email, when the email change is synced, then the old email is no longer a network member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    expect(await getNetworkMembership(oldEmail)).toBe(true);

    await changeEmail(authUserId, newEmail);

    expect(await getNetworkMembership(oldEmail)).toBe(false);
    expect(await getNetworkMembership(newEmail)).toBe(true);
  });

  it('given a cached user row, when the email change is synced, then the next read carries the new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    const readCachedUser = () =>
      cache({
        type: 'user',
        params: [authUserId],
        fetch: () => getUserByAuthId({ authUserId }),
      });

    expect((await readCachedUser())?.email).toBe(oldEmail.toLowerCase());

    await changeEmail(authUserId, newEmail);

    expect((await readCachedUser())?.email).toBe(newEmail.toLowerCase());
  });

  it('given a users row that already carries the email, when the sync runs again, then the allow list stays as it is', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email } = await testData.createStandaloneUser();

    await syncEmailChange({ authUserId, email });

    expect(await getAllowListUser({ email })).toBeDefined();
    expect(await readUserEmail(authUserId)).toBe(email.toLowerCase());
  });
});
