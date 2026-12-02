import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { EntityType, profiles } from '@op/db/schema';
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

  it.each(['the', 'of the', '%%', 'a%'])(
    'returns no results instead of a database error for %j',
    async (query) => {
      await expect(
        searchProfiles({ query, types: [EntityType.ORG] }),
      ).resolves.toEqual([{ type: EntityType.ORG, results: [] }]);
    },
  );

  // A negated phrase parses to text ending in ')', where appending ':*' is
  // another tsquery syntax error.
  it.each(['-"foo bar"', 'foo -"bar baz"'])(
    'does not error for the negated phrase %j',
    async (query) => {
      await expect(
        searchProfiles({ query, types: [EntityType.ORG] }),
      ).resolves.toBeDefined();
    },
  );

  it('does not find a person by their email address', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const user = await testData.createStandaloneUser();

    // The fixture names the individual profile after the email. A name that
    // differs from the address isolates the email predicate under test.
    await db
      .update(profiles)
      .set({ name: `someone ${randomUUID().replace(/[^a-f]/g, '')}` })
      .where(eq(profiles.id, user.userProfileId));

    // The fixture email can start with '-', which websearch_to_tsquery reads
    // as negation and a pure negation matches every profile. Stripping the
    // prefix keeps the query a positive term; an email predicate would still
    // substring-match the remainder.
    const emailQuery = user.email.replace(/^[^a-z0-9]+/i, '');
    const groups = await searchProfiles({
      query: emailQuery,
      types: [EntityType.INDIVIDUAL],
    });

    const ids = groups.flatMap((group) =>
      group.results.map((result) => result.id),
    );
    expect(ids).not.toContain(user.userProfileId);
  });

  it('still carries the email of a person found by name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const user = await testData.createStandaloneUser();

    // The invite flows dedupe on the email in the payload, so a rename to a
    // unique token proves the field survives a name match.
    const uniqueName = `payloadname${randomUUID().replace(/[^a-f]/g, '')}`;
    await db
      .update(profiles)
      .set({ name: uniqueName })
      .where(eq(profiles.id, user.userProfileId));

    const groups = await searchProfiles({
      query: uniqueName,
      types: [EntityType.INDIVIDUAL],
    });

    const match = groups
      .flatMap((group) => group.results)
      .find((result) => result.id === user.userProfileId);
    expect(match?.user?.email).toBe(user.email);
  });
});
