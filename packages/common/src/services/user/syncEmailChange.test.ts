import { cache } from '@op/cache';
import {
  TestOrganizationDataManager,
  TestPhoneAuthDataManager,
  TestProfileUserDataManager,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { allowList, users } from '@op/db/schema';
import { db } from '@op/db/test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { parsePhoneNumber } from '../notification/schemas';
import {
  getAllowListUser,
  getNetworkMembership,
  getUserByAuthId,
} from './index';
import { syncEmailChange } from './syncEmailChange';
import { allowListMetadataSchema } from './validators';

async function changeEmail(authUserId: string, email: string) {
  const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
    authUserId,
    { email, email_confirm: true },
  );
  if (error) {
    throw new Error(`Failed to change the auth email: ${error.message}`);
  }
  await syncEmailChange({ authUserId });
}

async function setAuthEmail(authUserId: string, email: string) {
  const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
    authUserId,
    { email, email_confirm: true },
  );
  if (error) {
    throw new Error(`Failed to change the auth email: ${error.message}`);
  }
}

async function markAccess(email: string, marker: string) {
  await db.insert(allowList).values({ email, metadata: { roleId: marker } });
}

async function readMarkers(email: string) {
  const rows = await db
    .select({ metadata: allowList.metadata })
    .from(allowList)
    .where(eq(allowList.email, email));
  return rows
    .map((row) => allowListMetadataSchema.safeParse(row.metadata).data?.roleId)
    .filter((marker) => marker !== undefined)
    .sort();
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

  it('given a stale users row holds the new email, when the email change is synced, then the stale row takes its auth email back', async ({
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
    expect(await readUserEmail(staleUser.authUserId)).toBe(
      staleUser.email.toLowerCase(),
    );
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

    await syncEmailChange({ authUserId });

    expect(await getAllowListUser({ email })).toBeDefined();
    expect(await readUserEmail(authUserId)).toBe(email.toLowerCase());
  });
});

describe.concurrent('syncEmailChange with a displaced user', () => {
  it('given A moved X to Y without a sync, when B takes X and syncs first, then A keeps access at Y and B gains none at X', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const userA = await testData.createStandaloneUser();
    const userB = await testData.createStandaloneUser('example.com');
    const emailX = userA.email;
    const emailY = testData.reserveEmail();
    testData.trackAllowListEmail(emailY);

    expect(await getNetworkMembership(emailX)).toBe(true);

    const { error } = await supabaseTestAdminClient.auth.admin.updateUserById(
      userA.authUserId,
      { email: emailY, email_confirm: true },
    );
    expect(error).toBeNull();

    await changeEmail(userB.authUserId, emailX);

    expect(await getNetworkMembership(emailX)).toBe(false);
    expect(await getAllowListUser({ email: emailY })).toBeDefined();
    expect(await readUserEmail(userA.authUserId)).toBe(emailY.toLowerCase());
    expect(await readUserEmail(userB.authUserId)).toBe(emailX.toLowerCase());

    await syncEmailChange({ authUserId: userA.authUserId });

    expect(await getAllowListUser({ email: emailY })).toBeDefined();
    expect(await getAllowListUser({ email: emailX })).toBeUndefined();
  });

  it('given a stale holder of X with no auth email, when B takes X and syncs, then the holder lets go of X and B gains none of its access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const phoneData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const holderAuthUserId = await phoneData.createUser({
      phone: parsePhoneNumber('+15005551901'),
      confirmed: true,
    });
    const userB = await testData.createStandaloneUser('example.com');
    const emailX = testData.reserveEmail();
    testData.trackAllowListEmail(emailX);

    // A phone-only account that once held X kept it in users.email.
    await db
      .update(users)
      .set({ email: emailX.toLowerCase() })
      .where(eq(users.authUserId, holderAuthUserId));
    await db.insert(allowList).values({ email: emailX.toLowerCase() });

    await changeEmail(userB.authUserId, emailX);

    expect(await readUserEmail(holderAuthUserId)).toBeNull();
    expect(await readUserEmail(userB.authUserId)).toBe(emailX.toLowerCase());
    expect(await getNetworkMembership(emailX)).toBe(false);
  });
});

describe.concurrent('syncEmailChange with unsynced users in a cycle or chain', () => {
  it('given two unsynced users who swapped emails, when one syncs, then each keeps their own access at their new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const userA = await testData.createStandaloneUser();
    const userB = await testData.createStandaloneUser();
    const emailX = userA.email.toLowerCase();
    const emailY = userB.email.toLowerCase();
    const emailT = testData.reserveEmail();
    testData.trackAllowListEmail(emailT);
    await markAccess(emailX, 'user-a');
    await markAccess(emailY, 'user-b');

    await setAuthEmail(userB.authUserId, emailT);
    await setAuthEmail(userA.authUserId, emailY);
    await setAuthEmail(userB.authUserId, emailX);

    await syncEmailChange({ authUserId: userB.authUserId });
    await syncEmailChange({ authUserId: userA.authUserId });

    expect(await readUserEmail(userA.authUserId)).toBe(emailY);
    expect(await readUserEmail(userB.authUserId)).toBe(emailX);
    expect(await readMarkers(emailY)).toEqual(['user-a']);
    expect(await readMarkers(emailX)).toEqual(['user-b']);
    expect(await getNetworkMembership(emailX)).toBe(true);
    expect(await getNetworkMembership(emailY)).toBe(true);
  });

  it('given two unsynced users who swapped emails, when both sync at once, then each keeps their own access at their new email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const userA = await testData.createStandaloneUser();
    const userB = await testData.createStandaloneUser();
    const emailX = userA.email.toLowerCase();
    const emailY = userB.email.toLowerCase();
    const emailT = testData.reserveEmail();
    testData.trackAllowListEmail(emailT);
    await markAccess(emailX, 'user-a');
    await markAccess(emailY, 'user-b');

    await setAuthEmail(userB.authUserId, emailT);
    await setAuthEmail(userA.authUserId, emailY);
    await setAuthEmail(userB.authUserId, emailX);

    await Promise.allSettled([
      syncEmailChange({ authUserId: userA.authUserId }),
      syncEmailChange({ authUserId: userB.authUserId }),
    ]);

    expect(await readUserEmail(userA.authUserId)).toBe(emailY);
    expect(await readUserEmail(userB.authUserId)).toBe(emailX);
    expect(await readMarkers(emailY)).toEqual(['user-a']);
    expect(await readMarkers(emailX)).toEqual(['user-b']);
  });

  it('given a chain of five unsynced users that each took the email of the next, when the first syncs, then every user keeps their own access', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const chain = await Promise.all(
      Array.from({ length: 5 }, () => testData.createStandaloneUser()),
    );
    const oldEmails = chain.map((user) => user.email.toLowerCase());
    const lastEmail = testData.reserveEmail().toLowerCase();
    testData.trackAllowListEmail(lastEmail);
    const newEmails = [...oldEmails.slice(1), lastEmail];

    for (const [index, email] of oldEmails.entries()) {
      await markAccess(email, `user-${index}`);
    }
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      await setAuthEmail(chain[index]!.authUserId, newEmails[index]!);
    }

    await syncEmailChange({ authUserId: chain[0]!.authUserId });

    for (const [index, user] of chain.entries()) {
      expect(await readUserEmail(user.authUserId)).toBe(newEmails[index]);
      expect(await readMarkers(newEmails[index]!)).toEqual([`user-${index}`]);
    }
    expect(await readMarkers(oldEmails[0]!)).toEqual([]);
  });
});

describe.concurrent('syncEmailChange after a later change', () => {
  it('given a later email change already synced, when another sync arrives late, then the user stays at their current auth email', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email } = await testData.createStandaloneUser();
    const emailY = testData.reserveEmail().toLowerCase();
    const emailZ = testData.reserveEmail().toLowerCase();
    testData.trackAllowListEmail(emailY);
    testData.trackAllowListEmail(emailZ);
    await markAccess(email.toLowerCase(), 'user');

    await setAuthEmail(authUserId, emailY);
    await syncEmailChange({ authUserId });
    await setAuthEmail(authUserId, emailZ);
    await syncEmailChange({ authUserId });

    await syncEmailChange({ authUserId });

    expect(await readUserEmail(authUserId)).toBe(emailZ);
    expect(await readMarkers(emailZ)).toEqual(['user']);
    expect(await readMarkers(emailY)).toEqual([]);
  });

  it('given a user with no auth email, when a sync runs, then nothing changes', async ({
    task,
    onTestFinished,
  }) => {
    const phoneData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const authUserId = await phoneData.createUser({
      phone: parsePhoneNumber('+15005551902'),
      confirmed: true,
    });

    await expect(syncEmailChange({ authUserId })).resolves.toBeUndefined();
    expect(await readUserEmail(authUserId)).toBeNull();
  });
});
