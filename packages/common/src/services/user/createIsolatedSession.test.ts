import {
  TEST_USER_DEFAULT_PASSWORD,
  createIsolatedSession,
  createIsolatedTestClient,
  createTestUser,
  deleteTestAuthUser,
  supabaseTestAdminClient,
} from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { profiles } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { type TestContext, describe, expect, it, vi } from 'vitest';

const MILLISECONDS_PER_MINUTE = 60_000;

describe('createIsolatedSession', () => {
  it('returns the session that createTestUser kept, also for an upper-case email', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const created = await createTestUser(email);
    const createdUser = assertCreatedUser(created);
    registerUserCleanup({ authUserId: createdUser.id, onTestFinished });

    const { session } = await createIsolatedSession(email);
    const upperCase = await createIsolatedSession(email.toUpperCase());

    expect(session.access_token).toBe(created.session?.access_token);
    expect(upperCase.session.access_token).toBe(created.session?.access_token);
  });

  it('rejects a wrong password when createTestUser kept a session', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const createdUser = assertCreatedUser(await createTestUser(email));
    registerUserCleanup({ authUserId: createdUser.id, onTestFinished });

    await expect(
      createIsolatedSession(email, `Wrong_${TEST_USER_DEFAULT_PASSWORD}`),
    ).rejects.toThrow(/Failed to sign in user/);
  });

  it('rejects the email of a deleted user, and returns the new user after a new sign-up', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const deletedUser = assertCreatedUser(await createTestUser(email));
    registerUserCleanup({ authUserId: deletedUser.id, onTestFinished });

    await deleteUser(deletedUser.id);

    await expect(createIsolatedSession(email)).rejects.toThrow(
      /Failed to sign in user/,
    );

    const newUser = assertCreatedUser(await createTestUser(email));
    registerUserCleanup({ authUserId: newUser.id, onTestFinished });

    const { session } = await createIsolatedSession(email);

    expect(newUser.id).not.toBe(deletedUser.id);
    expect(session.user.id).toBe(newUser.id);
  });

  it('signs in each time for a user that createTestUser did not make', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const { data, error } = await supabaseTestAdminClient.auth.admin.createUser(
      { email, password: TEST_USER_DEFAULT_PASSWORD, email_confirm: true },
    );
    if (error) {
      throw error;
    }
    registerUserCleanup({ authUserId: data.user.id, onTestFinished });

    const first = await createIsolatedSession(email);
    const second = await createIsolatedSession(email);

    expect(first.session.user.id).toBe(data.user.id);
    expect(second.session.refresh_token).not.toBe(first.session.refresh_token);
    expect(second.session.access_token).not.toBe(first.session.access_token);
  });

  it('signs in again when the kept session expires within the margin', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const created = await createTestUser(email);
    const createdUser = assertCreatedUser(created);
    registerUserCleanup({ authUserId: createdUser.id, onTestFinished });

    // The expiry check runs before the first `await` in createIsolatedSession,
    // so the clock is wrong only in synchronous code that no other test shares.
    const now = Date.now();
    const dateNowSpy = vi
      .spyOn(Date, 'now')
      .mockReturnValue(now + 56 * MILLISECONDS_PER_MINUTE);
    let pendingSession: ReturnType<typeof createIsolatedSession>;
    try {
      pendingSession = createIsolatedSession(email);
    } finally {
      dateNowSpy.mockRestore();
    }
    const { session } = await pendingSession;

    expect(session.user.id).toBe(createdUser.id);
    expect(session.access_token).not.toBe(created.session?.access_token);
  });
});

describe('createTestUser', () => {
  it('makes a user that signs in with the default password and keeps the cost-5 hash after the sign-in', async ({
    onTestFinished,
  }) => {
    const email = createEmail();
    const createdUser = assertCreatedUser(await createTestUser(email));
    registerUserCleanup({ authUserId: createdUser.id, onTestFinished });

    const { data, error } =
      await createIsolatedTestClient().auth.signInWithPassword({
        email,
        password: TEST_USER_DEFAULT_PASSWORD,
      });
    const [authUser] = await db.execute<{ encrypted_password: string }>(
      sql`select encrypted_password from auth.users where id = ${createdUser.id}`,
    );

    expect(error).toBeNull();
    expect(data.user?.id).toBe(createdUser.id);
    // This fails if a GoTrue upgrade hashes a cost-5 hash again at sign-in.
    expect(authUser?.encrypted_password).toMatch(/^\$2[ab]\$05\$/);
  });
});

function createEmail() {
  return `isolated-session-${randomUUID()}@example.com`;
}

function assertCreatedUser(
  created: Awaited<ReturnType<typeof createTestUser>>,
) {
  if (!created.user || !created.session) {
    throw new Error('createTestUser returned no user or no session');
  }
  return created.user;
}

function registerUserCleanup({
  authUserId,
  onTestFinished,
}: {
  authUserId: string;
  onTestFinished: TestContext['onTestFinished'];
}) {
  onTestFinished(() => deleteUser(authUserId));
}

// The sign-up trigger makes a profile that the auth user delete does not remove.
async function deleteUser(authUserId: string) {
  const userRow = await db.query.users.findFirst({ where: { authUserId } });
  if (userRow?.profileId) {
    await db.delete(profiles).where(eq(profiles.id, userRow.profileId));
  }

  const { error } = await deleteTestAuthUser(authUserId);
  if (error && error.status !== 404) {
    throw error;
  }
}
