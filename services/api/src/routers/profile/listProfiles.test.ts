import { TestOrganizationDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  EntityType,
  organizationsStrategies,
  organizationsTerms,
  profiles,
  taxonomyTerms,
} from '@op/db/schema';
import { inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import profileRouter from '.';
import {
  createIsolatedSession,
  createTestContextWithSession,
} from '../../test/supabase-utils';
import { createCallerFactory } from '../../trpcFactory';

describe.concurrent('profile.list', () => {
  const createCaller = createCallerFactory(profileRouter);

  const createTerms = async (
    taskId: string,
    onTestFinished: (fn: () => Promise<void>) => void,
  ) => {
    const [focusArea, otherFocusArea, strategy] = await db
      .insert(taxonomyTerms)
      .values([
        {
          termUri: `test:focus:${taskId}`,
          label: `Test Focus ${taskId}`,
          facet: 'focusArea',
        },
        {
          termUri: `test:focus2:${taskId}`,
          label: `Test Focus 2 ${taskId}`,
          facet: 'focusArea',
        },
        {
          termUri: `test:strategy:${taskId}`,
          label: `Test Strategy ${taskId}`,
          facet: 'strategy',
        },
      ])
      .returning({ id: taxonomyTerms.id });
    if (!focusArea || !otherFocusArea || !strategy) {
      throw new Error('Failed to insert taxonomy term fixtures');
    }
    // Deleting a term cascades to organizations_terms/_strategies.
    onTestFinished(async () => {
      await db
        .delete(taxonomyTerms)
        .where(
          inArray(taxonomyTerms.id, [
            focusArea.id,
            otherFocusArea.id,
            strategy.id,
          ]),
        );
    });
    return {
      focusAreaId: focusArea.id,
      otherFocusAreaId: otherFocusArea.id,
      strategyId: strategy.id,
    };
  };

  // Scopes a list to this test's organizations, so concurrent writes from
  // other tests can't move rows between pages.
  const createTaggedOrgs = async (
    count: number,
    taskId: string,
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) => {
    const testData = new TestOrganizationDataManager(taskId, onTestFinished);
    const { focusAreaId } = await createTerms(taskId, onTestFinished);
    const orgs = await Promise.all(
      Array.from({ length: count }, () =>
        testData.createOrganization({ users: { admin: 1 } }),
      ),
    );
    await db.insert(organizationsTerms).values(
      orgs.map(({ organization }) => ({
        organizationId: organization.id,
        taxonomyTermId: focusAreaId,
      })),
    );
    const [firstOrg] = orgs;
    if (!firstOrg) {
      throw new Error('Failed to create organizations');
    }
    const { session } = await createIsolatedSession(firstOrg.adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));
    return {
      focusAreaId,
      profileIds: orgs.map(({ organization }) => organization.profileId),
      caller,
    };
  };

  // Stops after more items or pages than expected, so a cursor loop can't
  // spin forever, even on empty pages.
  const listAllPages = async (
    caller: ReturnType<typeof createCaller>,
    // The list input is optional (`void | undefined | {...}`); Omit on that
    // union keeps no keys, so strip the empty members or nothing is checked.
    input: Omit<
      Exclude<
        Parameters<ReturnType<typeof createCaller>['list']>[0],
        void | undefined
      >,
      'cursor'
    >,
    expectedCount: number,
  ) => {
    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Awaited<ReturnType<typeof caller.list>> = await caller.list({
        ...input,
        cursor,
      });
      ids.push(...page.items.map((item) => item.id));
      cursor = page.next;
      pages++;
    } while (cursor && ids.length <= expectedCount && pages <= expectedCount);
    // A cursor left after the cap means paging never ended.
    expect(cursor).toBeNull();
    return ids;
  };

  it('should return paginated response structure', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.list({
      limit: 10,
      types: [EntityType.ORG],
    });

    expect(result).toHaveProperty('items');
    expect(result).toHaveProperty('next');
    expect(Array.isArray(result.items)).toBe(true);
  });

  it('should include created profiles in results', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);

    // Create organizations - each has an associated profile
    const [org1, org2, org3] = await Promise.all([
      testData.createOrganization({ users: { admin: 1 } }),
      testData.createOrganization({ users: { admin: 1 } }),
      testData.createOrganization({ users: { admin: 1 } }),
    ]);

    const createdProfileIds = new Set([
      org1.organization.profileId,
      org2.organization.profileId,
      org3.organization.profileId,
    ]);

    const { session } = await createIsolatedSession(org1.adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    const result = await caller.list({
      limit: 1000,
      types: [EntityType.ORG],
    });

    const foundProfileIds = result.items
      .filter((item) => createdProfileIds.has(item.id))
      .map((item) => item.id);

    expect(foundProfileIds.length).toBe(createdProfileIds.size);
  });

  it('should not return duplicate items across pages', async ({
    task,
    onTestFinished,
  }) => {
    const { focusAreaId, profileIds, caller } = await createTaggedOrgs(
      5,
      task.id,
      onTestFinished,
    );

    const allIds = await listAllPages(
      caller,
      { limit: 2, types: [EntityType.ORG], focusAreaIds: [focusAreaId] },
      profileIds.length,
    );

    // Equal sorted lists of unique ids also rule out duplicates.
    expect([...allIds].sort()).toEqual([...profileIds].sort());
  });

  it('should eventually return null next cursor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createOrganization({
      users: { admin: 1 },
    });

    const { session } = await createIsolatedSession(adminUser.email);
    const caller = createCaller(await createTestContextWithSession(session));

    // Paginate until we reach the end
    let cursor: string | null | undefined = undefined;
    let reachedEnd = false;
    let pageCount = 0;
    const maxPages = 1000; // Safety limit

    while (pageCount < maxPages) {
      const result = await caller.list({
        limit: 100,
        cursor,
        types: [EntityType.ORG],
      });

      if (result.next === null) {
        reachedEnd = true;
        break;
      }

      cursor = result.next;
      pageCount++;
    }

    expect(reachedEnd).toBe(true);
  });

  describe('term filters and ordering', () => {
    it('returns only organizations tagged with the focus area', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestOrganizationDataManager(task.id, onTestFinished);
      const { focusAreaId } = await createTerms(task.id, onTestFinished);
      const tagged = await testData.createOrganization({ users: { admin: 1 } });
      await db.insert(organizationsTerms).values({
        organizationId: tagged.organization.id,
        taxonomyTermId: focusAreaId,
      });

      const { session } = await createIsolatedSession(tagged.adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));
      const result = await caller.list({
        limit: 100,
        types: [EntityType.ORG],
        focusAreaIds: [focusAreaId],
      });

      expect(result.items.map((item) => item.id)).toEqual([
        tagged.organization.profileId,
      ]);
    });

    it('matches organizations tagged with any of the focus areas', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestOrganizationDataManager(task.id, onTestFinished);
      const { focusAreaId, otherFocusAreaId } = await createTerms(
        task.id,
        onTestFinished,
      );
      const [first, second, untagged] = await Promise.all([
        testData.createOrganization({ users: { admin: 1 } }),
        testData.createOrganization({ users: { admin: 1 } }),
        testData.createOrganization({ users: { admin: 1 } }),
      ]);
      await db.insert(organizationsTerms).values([
        { organizationId: first.organization.id, taxonomyTermId: focusAreaId },
        {
          organizationId: second.organization.id,
          taxonomyTermId: otherFocusAreaId,
        },
      ]);

      const { session } = await createIsolatedSession(first.adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));
      const result = await caller.list({
        limit: 100,
        types: [EntityType.ORG],
        focusAreaIds: [focusAreaId, otherFocusAreaId],
      });

      const ids = result.items.map((item) => item.id);
      expect(ids).toHaveLength(2);
      expect(ids).toEqual(
        expect.arrayContaining([
          first.organization.profileId,
          second.organization.profileId,
        ]),
      );
      expect(ids).not.toContain(untagged.organization.profileId);
    });

    it('returns only organizations tagged with the strategy', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestOrganizationDataManager(task.id, onTestFinished);
      const { strategyId } = await createTerms(task.id, onTestFinished);
      const tagged = await testData.createOrganization({ users: { admin: 1 } });
      await db.insert(organizationsStrategies).values({
        organizationId: tagged.organization.id,
        taxonomyTermId: strategyId,
      });

      const { session } = await createIsolatedSession(tagged.adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));
      const result = await caller.list({
        limit: 100,
        types: [EntityType.ORG],
        strategyIds: [strategyId],
      });

      expect(result.items.map((item) => item.id)).toEqual([
        tagged.organization.profileId,
      ]);
    });

    it('requires both filters when both are given', async ({
      task,
      onTestFinished,
    }) => {
      const testData = new TestOrganizationDataManager(task.id, onTestFinished);
      const { focusAreaId, strategyId } = await createTerms(
        task.id,
        onTestFinished,
      );
      const [both, focusOnly] = await Promise.all([
        testData.createOrganization({ users: { admin: 1 } }),
        testData.createOrganization({ users: { admin: 1 } }),
      ]);
      await db.insert(organizationsTerms).values([
        { organizationId: both.organization.id, taxonomyTermId: focusAreaId },
        {
          organizationId: focusOnly.organization.id,
          taxonomyTermId: focusAreaId,
        },
      ]);
      await db.insert(organizationsStrategies).values({
        organizationId: both.organization.id,
        taxonomyTermId: strategyId,
      });

      const { session } = await createIsolatedSession(both.adminUser.email);
      const caller = createCaller(await createTestContextWithSession(session));
      const result = await caller.list({
        limit: 100,
        types: [EntityType.ORG],
        focusAreaIds: [focusAreaId],
        strategyIds: [strategyId],
      });

      expect(result.items.map((item) => item.id)).toEqual([
        both.organization.profileId,
      ]);
    });

    it.for([
      ['createdAt', 'asc'],
      ['createdAt', 'desc'],
      ['updatedAt', 'asc'],
      ['updatedAt', 'desc'],
    ] as const)(
      'pages through equal %s values (%s) in id order',
      async ([orderBy, dir], { task, onTestFinished }) => {
        const { focusAreaId, profileIds, caller } = await createTaggedOrgs(
          3,
          task.id,
          onTestFinished,
        );
        await db
          .update(profiles)
          .set({
            createdAt: '2026-01-01T00:00:00.123456Z',
            updatedAt: '2026-01-01T00:00:00.123456Z',
          })
          .where(inArray(profiles.id, profileIds));

        const seen = await listAllPages(
          caller,
          {
            limit: 1,
            types: [EntityType.ORG],
            focusAreaIds: [focusAreaId],
            orderBy,
            dir,
          },
          profileIds.length,
        );

        const idOrder = [...profileIds].sort();
        expect(seen).toEqual(dir === 'asc' ? idOrder : idOrder.reverse());
      },
    );
  });
});
