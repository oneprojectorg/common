import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.list', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'none');
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'anon');
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'user');
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.list({}));
    },
  ),
});

// Later than any project another test makes, so these two lead the list.
const NEWER = '2998-01-01 00:00:00.000002+00';
const OLDER = '2998-01-01 00:00:00.000001+00';

describe('projects.list', () => {
  it('pages through the projects with the cursor it returns', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: newer } = await testData.createProject({ steward });
    await Promise.all([
      db
        .update(projects)
        .set({ createdAt: OLDER })
        .where(eq(projects.id, older.id)),
      db
        .update(projects)
        .set({ createdAt: NEWER })
        .where(eq(projects.id, newer.id)),
    ]);
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const firstPage = await caller.projects.list({ limit: 1 });
    expect(firstPage.items).toEqual([
      {
        ...newer,
        // Pinning `createdAt` above also moves `updatedAt`.
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    ]);
    expect(firstPage.next).toEqual(expect.any(String));

    const secondPage = await caller.projects.list({
      cursor: firstPage.next,
      limit: 1,
    });
    expect(secondPage.items.map((project) => project.id)).toEqual([older.id]);
  });

  it('filters by steward and by the caller organizations, and returns each project with its stewards', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const outsider = await testData.createUser();
    const [memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(outsider.email ?? ''),
    ]);

    const [bySteward, byCallerOrganizations, forOutsider] = await Promise.all([
      outsiderCaller.projects.list({ stewardProfileId: steward.profileId }),
      memberCaller.projects.list({ stewardedByCallerOrganizations: true }),
      outsiderCaller.projects.list({ stewardedByCallerOrganizations: true }),
    ]);

    expect(bySteward.items).toEqual([project]);
    expect(byCallerOrganizations.items).toEqual([project]);
    expect(byCallerOrganizations.items[0]?.stewards).toEqual([
      expect.objectContaining({ id: steward.profileId }),
    ]);
    expect(forOutsider).toEqual({ items: [], next: null });
  });

  it('returns the accepted stewards of each project only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    await testData.addPendingSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { items } = await caller.projects.list({
      stewardProfileId: steward.profileId,
    });

    expect(items.map(({ stewards }) => stewards.map(({ id }) => id))).toEqual([
      [steward.profileId],
    ]);
  });
});
