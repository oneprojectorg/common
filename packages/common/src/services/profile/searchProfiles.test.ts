import { TestProfileUserDataManager } from '@op/common/testing';
import { EntityType } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { searchProfiles } from './searchProfiles';

describe.concurrent('searchProfiles', () => {
  it('never returns a phase profile, even when asked for', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // The org proves the word is searchable.
    const word = `phasesearch${randomUUID().replace(/[^a-f]/g, '')}`;
    const [{ profile: org }, { profile: phase }] = await Promise.all([
      testData.createProfile({
        type: EntityType.ORG,
        profileName: word,
        users: { admin: 0 },
      }),
      testData.createProfile({
        type: EntityType.PHASE,
        profileName: word,
        users: { admin: 0 },
      }),
    ]);

    const groups = await searchProfiles({
      query: word,
      types: [EntityType.PHASE, EntityType.ORG],
    });

    expect(groups.map((group) => group.type)).toEqual([EntityType.ORG]);
    const ids = groups.flatMap((group) =>
      group.results.map((result) => result.id),
    );
    expect(ids).toContain(org.id);
    expect(ids).not.toContain(phase.id);
  });

  it('returns a project profile only to a caller that asks for projects', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);

    // The org proves the word is searchable.
    const word = `projectsearch${randomUUID().replace(/[^a-f]/g, '')}`;
    const [{ profile: org }, { profile: project }] = await Promise.all([
      testData.createProfile({
        type: EntityType.ORG,
        profileName: word,
        users: { admin: 0 },
      }),
      testData.createProfile({
        type: EntityType.PROJECT,
        profileName: word,
        users: { admin: 0 },
      }),
    ]);

    const [withoutTypes, withoutProjects, withProjects] = await Promise.all([
      searchProfiles({ query: word }),
      searchProfiles({ query: word, types: [EntityType.ORG] }),
      searchProfiles({
        query: word,
        types: [EntityType.ORG, EntityType.PROJECT],
      }),
    ]);

    const idsOf = (groups: typeof withoutProjects) =>
      groups.flatMap((group) => group.results.map((result) => result.id));
    expect(idsOf(withoutProjects)).toContain(org.id);
    expect(idsOf(withoutProjects)).not.toContain(project.id);
    expect(idsOf(withoutTypes)).not.toContain(project.id);
    expect(idsOf(withProjects)).toContain(project.id);
  });
});
