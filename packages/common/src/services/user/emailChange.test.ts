import {
  TestOrganizationDataManager,
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { allowList, users } from '@op/db/schema';
import { db } from '@op/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { getAllowListUser } from './index';

async function changeAuthEmail(authUserId: string, email: string) {
  const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
    authUserId,
    { email, email_confirm: true },
  );
  if (error) {
    throw new Error(`Failed to change the auth email: ${error.message}`);
  }
}

describe.concurrent('allow list after an email change', () => {
  it('given an allow-listed user, when the auth email changes, then the allow list holds the new email and not the old one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email: oldEmail } =
      await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    expect(await getAllowListUser({ email: oldEmail })).toBeDefined();

    await changeAuthEmail(authUserId, newEmail);

    expect(await getAllowListUser({ email: newEmail })).toBeDefined();
    expect(await getAllowListUser({ email: oldEmail })).toBeUndefined();
  });

  it('given an allow-list entry for an organization, when the auth email changes, then the entry keeps its organization and metadata', async ({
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

    await changeAuthEmail(authUserId, newEmail);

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

  it('given the new email already has the same allow-list entry, when the auth email changes, then the change succeeds and the old email leaves the allow list', async ({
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

    await changeAuthEmail(authUserId, newEmail);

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

  it('given a user, when the auth email changes, then the users row carries the new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();
    const newEmail = testData.reserveEmail();
    testData.trackAllowListEmail(newEmail);

    await changeAuthEmail(authUserId, newEmail);

    const [user] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.authUserId, authUserId));

    expect(user?.email).toBe(newEmail.toLowerCase());
  });
});

describe.concurrent('users.email after an email change', () => {
  it('given a stale users row holds an email, when another user changes to that email, then the change succeeds and the stale row lets go of it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const staleUser = await testData.createStandaloneUser();
    const changingUser = await testData.createStandaloneUser();
    const freedEmail = testData.reserveEmail();
    testData.trackAllowListEmail(freedEmail);

    // The trigger before this fix left users.email behind on an email change.
    await db
      .update(users)
      .set({ email: freedEmail.toLowerCase() })
      .where(eq(users.authUserId, staleUser.authUserId));

    await changeAuthEmail(changingUser.authUserId, freedEmail);

    const readEmail = async (authUserId: string) => {
      const [row] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.authUserId, authUserId));
      return row?.email;
    };

    expect(await readEmail(changingUser.authUserId)).toBe(
      freedEmail.toLowerCase(),
    );
    expect(await readEmail(staleUser.authUserId)).toBeNull();
  });
});
