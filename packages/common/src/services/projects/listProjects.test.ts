import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { listProjects } from './listProjects';

// Later than any project another test makes, and microseconds apart: a cursor
// that went through a JS Date would drop them and repeat or skip a row.
const NEWER = '2999-01-01 00:00:00.000002+00';
const OLDER = '2999-01-01 00:00:00.000001+00';

const setCreatedAt = (projectId: string, createdAt: string) =>
  db.update(projects).set({ createdAt }).where(eq(projects.id, projectId));

describe('listProjects', () => {
  it('lists projects newest first and pages through them with a cursor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: tiedFirst } = await testData.createProject({ steward });
    const { project: tiedSecond } = await testData.createProject({ steward });

    await Promise.all([
      setCreatedAt(older.id, OLDER),
      setCreatedAt(tiedFirst.id, NEWER),
      setCreatedAt(tiedSecond.id, NEWER),
    ]);
    // Equal timestamps fall back to the id, descending.
    const tied = [tiedFirst.id, tiedSecond.id].sort().reverse();
    const user = steward.admin;

    const firstPage = await listProjects({ user, cursor: null, limit: 2 });
    expect(firstPage.items.map((project) => project.id)).toEqual(tied);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await listProjects({
      user,
      cursor: firstPage.next,
      limit: 2,
    });
    expect(secondPage.items[0]).toMatchObject({
      id: older.id,
      name: older.name,
      slug: older.slug,
    });
  });

  it('lists only the projects one profile stewards, across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: tiedFirst } = await testData.createProject({ steward });
    const { project: tiedSecond } = await testData.createProject({ steward });
    const { project: otherProject } = await testData.createProject();

    await Promise.all([
      setCreatedAt(older.id, '2001-01-01 00:00:00.000001+00'),
      setCreatedAt(tiedFirst.id, '2001-01-01 00:00:00.000002+00'),
      setCreatedAt(tiedSecond.id, '2001-01-01 00:00:00.000002+00'),
      // Newest of all, so it would lead an unfiltered page.
      setCreatedAt(otherProject.id, NEWER),
    ]);
    const tied = [tiedFirst.id, tiedSecond.id].sort().reverse();
    const input = {
      user: steward.member,
      stewardProfileId: steward.profileId,
      limit: 2,
    };

    const firstPage = await listProjects({ ...input, cursor: null });
    expect(firstPage.items.map((project) => project.id)).toEqual(tied);

    const secondPage = await listProjects({ ...input, cursor: firstPage.next });
    expect(secondPage.items.map((project) => project.id)).toEqual([older.id]);
    expect(secondPage.next).toBeNull();
  });

  it('lists each project an organization of the caller stewards once, with its stewards in the order they were added', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [first, second] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const caller = first.admin;
    await testData.addOrganizationMember({
      user: caller,
      organizationId: second.organizationId,
      role: 'Member',
    });

    const { project: byFirst } = await testData.createProject({
      steward: first,
    });
    const { project: byBoth } = await testData.createProject({
      steward: first,
    });
    await testData.addSteward({ project: byBoth, steward: second });
    const { project: bySecond } = await testData.createProject({
      steward: second,
    });
    const { project: notTheCallers } = await testData.createProject();

    await Promise.all([
      setCreatedAt(byFirst.id, '2002-01-01 00:00:00.000001+00'),
      setCreatedAt(byBoth.id, '2002-01-01 00:00:00.000002+00'),
      setCreatedAt(bySecond.id, '2002-01-01 00:00:00.000003+00'),
      setCreatedAt(notTheCallers.id, NEWER),
    ]);
    const input = {
      user: caller,
      stewardedByCallerOrganizations: true,
      limit: 2,
    };

    const firstPage = await listProjects({ ...input, cursor: null });
    expect(firstPage.items.map((project) => project.id)).toEqual([
      bySecond.id,
      byBoth.id,
    ]);
    expect(firstPage.items[1]?.stewards.map((steward) => steward.id)).toEqual([
      first.profileId,
      second.profileId,
    ]);

    const secondPage = await listProjects({ ...input, cursor: firstPage.next });
    expect(secondPage.items.map((project) => project.id)).toEqual([byFirst.id]);
    expect(secondPage.next).toBeNull();

    const outsider = await testData.createUser();
    await expect(
      listProjects({ ...input, user: outsider, cursor: null }),
    ).resolves.toEqual({ items: [], next: null });
  });
});
