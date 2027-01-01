import { setProcessVisibility } from '@op/common';
import {
  TestDecisionsDataManager,
  TestProfileUserDataManager,
  setAnonymousParticipation,
} from '@op/common/testing';
import { GLOBAL_USER_PUBLIC } from '@op/core';
import { db, eq } from '@op/db/client';
import { accessRoles, profileUsers } from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import { describe, expect, it } from 'vitest';

import {
  createIsolatedSession,
  createIsolatedTestClient,
  createTestContextWithSession,
} from '../../../test/supabase-utils';
import { createCallerFactory } from '../../../trpcFactory';
import { usersRouter } from './index';

describe.concurrent('profile.users.listUsers', () => {
  const createCaller = createCallerFactory(usersRouter);

  it('should list all users for a profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 2 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.listUsers({
      profileId: profile.id,
    });

    expect(result.items).toHaveLength(3);
    expect(result.items.map((u) => u.email)).toContain(adminUser.email);
    expect(result.items.map((u) => u.email)).toContain(memberUsers[0]?.email);
    expect(result.items.map((u) => u.email)).toContain(memberUsers[1]?.email);
  });

  it('should return users with their roles', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.listUsers({
      profileId: profile.id,
    });

    const admin = result.items.find((u) => u.email === adminUser.email);
    expect(admin).toBeDefined();
    expect(admin?.roles).toHaveLength(1);
    expect(admin?.roles[0]?.name).toBe(ROLES.ADMIN.name);
  });

  it('should throw error for non-admin users', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers } = await testData.createProfile({
      users: { admin: 1, member: 1 },
    });

    const memberUser = memberUsers[0];
    if (!memberUser) {
      throw new Error('Expected memberUser to be defined');
    }

    const { session } = await createIsolatedSession(memberUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.listUsers({
        profileId: profile.id,
      }),
    ).rejects.toThrow(/not authorized/i);
  });

  it('should throw error for invalid profile ID', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createProfile();

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    await expect(
      caller.listUsers({
        profileId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toThrow(/not found/i);
  });

  describe('sorting', () => {
    it('should sort users by name with admin first in asc and last in desc', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const resultAsc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'name',
        dir: 'asc',
      });

      const resultDesc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'name',
        dir: 'desc',
      });

      expect(resultAsc.items).toHaveLength(3);
      expect(resultDesc.items).toHaveLength(3);

      // Test data creates names like "Test Admin User" and "Test Member User"
      // "Test Admin User" < "Test Member User" alphabetically (A < M after "Test ")
      // So admin should be first in ASC order and last in DESC order
      expect(resultAsc.items[0]?.email).toBe(adminUser.email);
      expect(resultDesc.items[resultDesc.items.length - 1]?.email).toBe(
        adminUser.email,
      );
    });

    it('should reverse order when switching between asc and desc for email', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const resultAsc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'email',
        dir: 'asc',
      });

      const resultDesc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'email',
        dir: 'desc',
      });

      expect(resultAsc.items).toHaveLength(3);
      expect(resultDesc.items).toHaveLength(3);

      // Emails are unique, so ascending and descending should be exact reverses
      const ascEmails = resultAsc.items.map((u) => u.email);
      const descEmails = resultDesc.items.map((u) => u.email);
      expect(ascEmails).toEqual([...descEmails].reverse());
    });

    it('should sort users by role with admin first in asc and last in desc', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const resultAsc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'role',
        dir: 'asc',
      });

      const resultDesc = await caller.listUsers({
        profileId: profile.id,
        orderBy: 'role',
        dir: 'desc',
      });

      expect(resultAsc.items).toHaveLength(3);
      expect(resultDesc.items).toHaveLength(3);

      // "Admin" comes before "Member" alphabetically
      // So admin should be first in ASC order and last in DESC order
      expect(resultAsc.items[0]?.email).toBe(adminUser.email);
      expect(resultDesc.items[resultDesc.items.length - 1]?.email).toBe(
        adminUser.email,
      );
    });
  });

  describe('global sentinel exclusion', () => {
    it('should exclude the GLOBAL_USER_PUBLIC sentinel participant', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 1 },
      });

      // Simulate the public-access grant: a real profile_users row anchored on
      // the GLOBAL_USER_PUBLIC sentinel (its auth.users + public.users rows are
      // seeded by seedGlobalUsers). Without the notInArray filter this leaks as
      // a ghost "Unknown" participant on the Manage Participants screen.
      const [sentinelRow] = await db
        .insert(profileUsers)
        .values({
          authUserId: GLOBAL_USER_PUBLIC,
          profileId: profile.id,
        })
        .returning();

      // Explicit cleanup in case the profile-cascade ordering changes.
      onTestFinished(async () => {
        if (sentinelRow) {
          await db
            .delete(profileUsers)
            .where(eq(profileUsers.id, sentinelRow.id));
        }
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
      });

      // Only the two real members are returned; the sentinel is filtered out.
      expect(result.items).toHaveLength(2);
      const emails = result.items.map((u) => u.email);
      expect(emails).toContain(adminUser.email);
      expect(emails).toContain(memberUsers[0]?.email);
    });
  });

  describe('search', () => {
    it('should return all users when no query is provided', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
      });

      expect(result.items).toHaveLength(3);
    });

    it('should filter users by name match', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Test data creates names like "Test Admin User" and "Test Member User"
      // Searching for "Admin" should only return the admin user
      const result = await caller.listUsers({
        profileId: profile.id,
        query: 'Admin',
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.email).toBe(adminUser.email);
    });

    it('should filter users by email match', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Test data creates emails like "{testId}-admin-{random}@oneproject.org"
      // Searching for "-member-" should only return member users
      const result = await caller.listUsers({
        profileId: profile.id,
        query: '-member-',
      });

      expect(result.items).toHaveLength(2);
      expect(result.items.map((u) => u.email)).toContain(memberUsers[0]?.email);
      expect(result.items.map((u) => u.email)).toContain(memberUsers[1]?.email);
    });

    it('should be case-insensitive', async ({ task, onTestFinished }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 1 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Search with lowercase should still match "Test Admin User"
      const result = await caller.listUsers({
        profileId: profile.id,
        query: 'admin',
      });

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.email).toBe(adminUser.email);
    });

    it('should return empty array when no matches found', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 1 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
        query: 'nonexistent-user-xyz',
      });

      expect(result.items).toHaveLength(0);
    });

    it('should reject queries shorter than 2 characters', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Single character query should be rejected with validation error
      await expect(
        caller.listUsers({
          profileId: profile.id,
          query: 'a',
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    });

    it('should work with sorting parameters', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Search for "member" and sort by email descending
      const result = await caller.listUsers({
        profileId: profile.id,
        query: 'member',
        orderBy: 'email',
        dir: 'desc',
      });

      expect(result.items).toHaveLength(2);
      // Verify results are sorted descending by email
      const emails = result.items.map((u) => u.email);
      expect(emails).toEqual([...emails].sort().reverse());
    });
  });

  describe('pagination', () => {
    it('should return paginated response with items and a next cursor', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
        limit: 2,
      });

      expect(result.items).toHaveLength(2);
      expect(result.next).toBeTruthy();
    });

    it('should return a null next when all results fit in limit', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
        limit: 10,
      });

      expect(result.items).toHaveLength(3);
      expect(result.next).toBeNull();
    });

    it('should paginate through all results using cursor with no duplicates', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 4 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Collect all emails across pages
      const allEmails: string[] = [];
      let cursor: string | null | undefined;
      let pageCount = 0;

      do {
        const page = await caller.listUsers({
          profileId: profile.id,
          limit: 2,
          cursor: cursor ?? undefined,
          orderBy: 'email',
          dir: 'asc',
        });

        allEmails.push(...page.items.map((u) => u.email!));
        cursor = page.next;
        pageCount++;

        // Safety check to prevent infinite loops
        if (pageCount > 10) {
          throw new Error('Too many pages - possible infinite loop');
        }
      } while (cursor);

      // Verify we got all 5 items
      expect(allEmails).toHaveLength(5);

      // Verify no duplicates
      const uniqueEmails = new Set(allEmails);
      expect(uniqueEmails.size).toBe(5);

      // Verify all expected users are present
      expect(allEmails).toContain(adminUser.email);
      memberUsers.forEach((m) => {
        expect(allEmails).toContain(m.email);
      });

      // Verify correct ascending order across all pages
      const sortedEmails = [...allEmails].sort();
      expect(allEmails).toEqual(sortedEmails);

      // Verify we needed 3 pages (2 + 2 + 1)
      expect(pageCount).toBe(3);
    });

    it('should work with search and pagination combined', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 4 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Search for "member" with pagination
      const allEmails: string[] = [];
      let cursor: string | null | undefined;

      do {
        const page = await caller.listUsers({
          profileId: profile.id,
          query: 'member',
          limit: 2,
          cursor: cursor ?? undefined,
          orderBy: 'email',
          dir: 'asc',
        });

        allEmails.push(...page.items.map((u) => u.email!));
        cursor = page.next;
      } while (cursor);

      // All 4 members returned, admin filtered out
      expect(allEmails).toHaveLength(4);
      expect(new Set(allEmails).size).toBe(4); // No duplicates
      expect(allEmails).not.toContain(adminUser.email);
      memberUsers.forEach((m) => {
        expect(allEmails).toContain(m.email);
      });
    });

    it('should return all results when no limit specified', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
      });

      // With only 3 users (less than default limit), all should be returned
      expect(result.items).toHaveLength(3);
      expect(result.next).toBeNull();
    });

    it('should throw error for invalid cursor', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      await expect(
        caller.listUsers({
          profileId: profile.id,
          limit: 10,
          cursor: 'invalid-cursor',
        }),
      ).rejects.toThrow();
    });

    it('should paginate correctly when ordering by name', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 4 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Collect all names across pages, ordered by name ascending
      const allNames: (string | null)[] = [];
      let cursor: string | null | undefined;
      let pageCount = 0;

      do {
        const page = await caller.listUsers({
          profileId: profile.id,
          limit: 2,
          cursor: cursor ?? undefined,
          orderBy: 'name',
          dir: 'asc',
        });

        allNames.push(...page.items.map((u) => u.name));
        cursor = page.next;
        pageCount++;

        if (pageCount > 10) {
          throw new Error('Too many pages - possible infinite loop');
        }
      } while (cursor);

      // Verify we got all 5 items
      expect(allNames).toHaveLength(5);

      // Verify no duplicates (by checking unique count matches total)
      const uniqueNames = new Set(allNames);
      expect(uniqueNames.size).toBe(5);

      // Verify correct alphabetical order
      const sortedNames = [...allNames].sort((a, b) =>
        (a ?? '').localeCompare(b ?? ''),
      );
      expect(allNames).toEqual(sortedNames);
    });

    it('should paginate correctly when ordering by role', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 4 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      // Collect all users across pages, ordered by role ascending
      const allEmails: string[] = [];
      let cursor: string | null | undefined;
      let pageCount = 0;

      do {
        const page = await caller.listUsers({
          profileId: profile.id,
          limit: 2,
          cursor: cursor ?? undefined,
          orderBy: 'role',
          dir: 'asc',
        });

        allEmails.push(...page.items.map((u) => u.email!));
        cursor = page.next;
        pageCount++;

        if (pageCount > 10) {
          throw new Error('Too many pages - possible infinite loop');
        }
      } while (cursor);

      // Verify we got all 5 items with no duplicates
      expect(allEmails).toHaveLength(5);
      expect(new Set(allEmails).size).toBe(5);

      // Admin should be first (A < M alphabetically)
      expect(allEmails[0]).toBe(adminUser.email);
    });
  });

  describe('roleId filter', () => {
    it('should return only members holding the given role', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser, memberUsers } = await testData.createProfile({
        users: { admin: 1, member: 2 },
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const membersResult = await caller.listUsers({
        profileId: profile.id,
        roleId: ROLES.MEMBER.id,
      });

      expect(membersResult.items).toHaveLength(2);
      const memberEmails = membersResult.items.map((u) => u.email);
      expect(memberEmails).toContain(memberUsers[0]?.email);
      expect(memberEmails).toContain(memberUsers[1]?.email);
      expect(memberEmails).not.toContain(adminUser.email);

      const adminsResult = await caller.listUsers({
        profileId: profile.id,
        roleId: ROLES.ADMIN.id,
      });

      expect(adminsResult.items).toHaveLength(1);
      expect(adminsResult.items[0]?.email).toBe(adminUser.email);
    });

    it('should return empty results for a role no member holds', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestProfileUserDataManager(task.id, onTestFinished);
      const { profile, adminUser } = await testData.createProfile({
        users: { admin: 1, member: 1 },
      });

      // A custom role for this profile that nobody holds
      const [customRole] = await db
        .insert(accessRoles)
        .values({
          name: `Unassigned Role ${task.id}`,
          profileId: profile.id,
        })
        .returning();

      if (!customRole) {
        throw new Error('Failed to create custom role');
      }

      onTestFinished(async () => {
        await db.delete(accessRoles).where(eq(accessRoles.id, customRole.id));
      });

      const { session } = await createIsolatedSession(adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));

      const result = await caller.listUsers({
        profileId: profile.id,
        roleId: customRole.id,
      });

      expect(result.items).toHaveLength(0);
      expect(result.next).toBeNull();
    });

    it(
      'should paginate with roleId across multiple pages without duplicates or gaps',
      { timeout: 120_000 },
      async ({ task, onTestFinished }) => {
        const testData = new TestProfileUserDataManager(
          task.id,
          onTestFinished,
        );
        const { profile, adminUser, memberUsers } =
          await testData.createProfile({
            users: { admin: 1, member: 28 },
          });

        const { session } = await createIsolatedSession(adminUser.email);
        const caller = createCaller(
          await createTestContextWithSession(session),
        );

        // Collect all member emails across pages
        const allEmails: string[] = [];
        let cursor: string | null | undefined;
        let pageCount = 0;

        do {
          const page = await caller.listUsers({
            profileId: profile.id,
            roleId: ROLES.MEMBER.id,
            limit: 25,
            cursor: cursor ?? undefined,
            orderBy: 'email',
            dir: 'asc',
          });

          allEmails.push(...page.items.map((u) => u.email!));
          cursor = page.next;
          pageCount++;

          // Safety check to prevent infinite loops
          if (pageCount > 10) {
            throw new Error('Too many pages - possible infinite loop');
          }
        } while (cursor);

        // All 28 members returned exactly once; the admin is filtered out
        expect(allEmails).toHaveLength(28);
        expect(new Set(allEmails).size).toBe(28);
        expect(allEmails).not.toContain(adminUser.email);
        memberUsers.forEach((m) => {
          expect(allEmails).toContain(m.email);
        });

        // 28 members with limit 25 -> exactly 2 pages
        expect(pageCount).toBe(2);
      },
    );
  });
});

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../../test/helpers/gating';

describeAccessTierGating('profile.listUsers', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.listUsers({
        profileId: '00000000-0000-0000-0000-000000000000',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.listUsers({
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.listUsers({
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.listUsers({
          profileId: '00000000-0000-0000-0000-000000000000',
        }),
      );
    },
  ),
});

describe.concurrent('profile.users.listUsers with a pseudonymous member', () => {
  const createCaller = createCallerFactory(usersRouter);

  it('shows the participant number, hides the identity, and keeps it out of search and cursors', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = instance.profileId;
    if (!instanceProfileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instanceProfileId],
    });
    const memberRow = await db.query.profileUsers.findFirst({
      where: { profileId: instanceProfileId, authUserId: member.authUserId },
      columns: { id: true },
    });
    if (!memberRow) {
      throw new Error('Test setup created no membership row');
    }

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));

    const before = await caller.listUsers({ profileId: instanceProfileId });
    const realName = before.items.find(
      (item) => item.id === memberRow.id,
    )?.name;
    if (!realName) {
      throw new Error('Test setup created a member without a name');
    }

    await setAnonymousParticipation(instance.id);
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });

    const listed = await caller.listUsers({ profileId: instanceProfileId });
    expect(listed.items.find((item) => item.id === memberRow.id)).toMatchObject(
      {
        name: '',
        email: null,
        about: null,
        profile: null,
        participantNumber: visibility.participantNumber,
      },
    );

    const searched = await caller.listUsers({
      profileId: instanceProfileId,
      query: realName,
    });
    expect(searched.items.map((item) => item.id)).not.toContain(memberRow.id);

    const firstPage = await caller.listUsers({
      profileId: instanceProfileId,
      limit: 1,
    });
    const cursorText = Buffer.from(firstPage.next ?? '', 'base64').toString(
      'utf8',
    );
    expect(cursorText).not.toContain(realName);
    expect(cursorText).not.toContain(member.email);
  });
  it('shows a phase member who is anonymous in the process by their number', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = instance.profileId;
    if (!instanceProfileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const phase = await db.query.processPhases.findFirst({
      where: { processInstanceId: instance.id },
      columns: { profileId: true },
    });
    if (!phase?.profileId) {
      throw new Error('Test setup created no phase profile');
    }
    const phaseProfileId = phase.profileId;
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instanceProfileId, phaseProfileId],
    });
    await testData.grantProfileAccess(
      phaseProfileId,
      setup.user.id,
      setup.userEmail,
      true,
    );
    const memberRow = await db.query.profileUsers.findFirst({
      where: { profileId: phaseProfileId, authUserId: member.authUserId },
      columns: { id: true },
    });
    if (!memberRow) {
      throw new Error('Test setup made the member no phase member');
    }
    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    const before = await caller.listUsers({ profileId: phaseProfileId });
    const realName = before.items.find(
      (item) => item.id === memberRow.id,
    )?.name;
    if (!realName) {
      throw new Error('Test setup created a member without a name');
    }

    await setAnonymousParticipation(instance.id);
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });
    const listed = await caller.listUsers({ profileId: phaseProfileId });
    const searched = await caller.listUsers({
      profileId: phaseProfileId,
      query: realName,
    });

    expect(listed.items.find((item) => item.id === memberRow.id)).toMatchObject(
      {
        name: '',
        email: null,
        participantNumber: visibility.participantNumber,
      },
    );
    expect(searched.items.map((item) => item.id)).not.toContain(memberRow.id);
  });

  it('shows a proposal author who is anonymous in the process by their number', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const instance = setup.instance.instance;
    const instanceProfileId = instance.profileId;
    if (!instanceProfileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    const member = await testData.createMemberUser({
      organization: { id: setup.organization.id },
      instanceProfileIds: [instanceProfileId],
    });
    const proposal = await testData.createProposal({
      userEmail: member.email,
      processInstanceId: instance.id,
      proposalData: { title: 'A shared proposal' },
    });
    const authorRow = await db.query.profileUsers.findFirst({
      where: { profileId: proposal.profileId, authUserId: member.authUserId },
      columns: { id: true },
    });
    if (!authorRow) {
      throw new Error('Test setup made the author no proposal member');
    }
    await testData.grantProfileAccess(
      proposal.profileId,
      setup.user.id,
      setup.userEmail,
      true,
    );
    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    const before = await caller.listUsers({ profileId: proposal.profileId });
    const realName = before.items.find(
      (item) => item.id === authorRow.id,
    )?.name;
    if (!realName) {
      throw new Error('Test setup created an author without a name');
    }

    await setAnonymousParticipation(instance.id);
    const visibility = await setProcessVisibility({
      input: { processInstanceId: instance.id, isAnonymous: true },
      user: member.user,
    });
    const listed = await caller.listUsers({ profileId: proposal.profileId });
    const searched = await caller.listUsers({
      profileId: proposal.profileId,
      query: realName,
    });

    expect(listed.items.find((item) => item.id === authorRow.id)).toMatchObject(
      {
        name: '',
        email: null,
        participantNumber: visibility.participantNumber,
      },
    );
    expect(searched.items.map((item) => item.id)).not.toContain(authorRow.id);
  });
});

describe.concurrent('profile.users.listUsers keyset pagination', () => {
  const createCaller = createCallerFactory(usersRouter);

  it('rejects a cursor whose id is not a uuid as an invalid cursor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const { caller, profileId } = await setupMembersWithSharedNames(testData);
    const forged = Buffer.from(
      JSON.stringify({ id: 'not-a-uuid', key: ['', ''] }),
    ).toString('base64');

    await expect(
      caller.listUsers({ profileId, limit: 1, cursor: forged }),
    ).rejects.toThrow('Invalid cursor');
  });

  async function setupMembersWithSharedNames(
    testData: TestDecisionsDataManager,
  ) {
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const profileId = setup.instance.instance.profileId;
    if (!profileId) {
      throw new Error('Test setup created an instance without a profile');
    }
    for (let index = 0; index < 3; index++) {
      const client = createIsolatedTestClient();
      const { data, error } = await client.auth.signInAnonymously();
      if (error || !data.user) {
        throw new Error(`Failed to sign in anonymously: ${error?.message}`);
      }
      testData.trackAuthUserForCleanup(data.user.id);
      const visitor = await db.query.users.findFirst({
        where: { authUserId: data.user.id },
        columns: { profileId: true },
      });
      if (visitor?.profileId) {
        testData.trackProfileForCleanup(visitor.profileId);
      }
      await db.insert(profileUsers).values({
        profileId,
        authUserId: data.user.id,
        name: 'Shared Visitor Name',
      });
    }

    const { session } = await createIsolatedSession(setup.userEmail);
    const caller = createCaller(await createTestContextWithSession(session));
    const all = await caller.listUsers({ profileId });

    return { caller, profileId, allIds: all.items.map((item) => item.id) };
  }

  for (const orderBy of ['name', 'email', 'role'] as const) {
    it(`returns every member once when names repeat and emails are missing, ordered by ${orderBy}`, async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { caller, profileId, allIds } =
        await setupMembersWithSharedNames(testData);

      const pagedIds: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page <= allIds.length; page++) {
        const result = await caller.listUsers({
          profileId,
          orderBy,
          limit: 1,
          cursor,
        });
        pagedIds.push(...result.items.map((item) => item.id));
        cursor = result.next;
        if (!cursor) {
          break;
        }
      }

      expect([...pagedIds].sort()).toEqual([...allIds].sort());
    });
  }

  for (const orderBy of ['name', 'email', 'role'] as const) {
    it(`keeps paging forward after the cursor's member is removed, ordered by ${orderBy}`, async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestDecisionsDataManager(task.id, onTestFinished);
      const { caller, profileId, allIds } =
        await setupMembersWithSharedNames(testData);

      const firstPage = await caller.listUsers({
        profileId,
        orderBy,
        limit: 1,
      });
      const removedId = firstPage.items[0]?.id;
      if (!removedId || !firstPage.next) {
        throw new Error('Test setup expected more than one page');
      }
      await db.delete(profileUsers).where(eq(profileUsers.id, removedId));

      const laterIds: string[] = [];
      let cursor: string | null = firstPage.next;
      for (let page = 0; cursor && page <= allIds.length; page++) {
        const result = await caller.listUsers({
          profileId,
          orderBy,
          limit: 1,
          cursor,
        });
        laterIds.push(...result.items.map((item) => item.id));
        cursor = result.next;
      }

      expect([...laterIds].sort()).toEqual(
        allIds.filter((id) => id !== removedId).sort(),
      );
    });
  }
});
