import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { listProjects } from './listProjects';

// Later than any project another test makes, and microseconds apart: a cursor
// that went through a JS Date would drop them and repeat or skip a row.
const NEWER = '2999-01-01 00:00:00.000002+00';
const OLDER = '2999-01-01 00:00:00.000001+00';

describe('listProjects', () => {
  it('lists projects newest first and pages through them with a cursor', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const older = await testData.createProject({ user: creator });
    const tiedFirst = await testData.createProject({ user: creator });
    const tiedSecond = await testData.createProject({ user: creator });

    await Promise.all([
      db
        .update(projects)
        .set({ createdAt: OLDER })
        .where(eq(projects.id, older.id)),
      ...[tiedFirst, tiedSecond].map((project) =>
        db
          .update(projects)
          .set({ createdAt: NEWER })
          .where(eq(projects.id, project.id)),
      ),
    ]);
    // Equal timestamps fall back to the id, descending.
    const tied = [tiedFirst.id, tiedSecond.id].sort().reverse();

    const firstPage = await listProjects({ cursor: null, limit: 2 });
    expect(firstPage.items.map((project) => project.id)).toEqual(tied);
    expect(firstPage.next).not.toBeNull();

    const secondPage = await listProjects({ cursor: firstPage.next, limit: 2 });
    expect(secondPage.items[0]).toMatchObject({
      id: older.id,
      name: older.name,
      slug: older.slug,
    });
  });
});
