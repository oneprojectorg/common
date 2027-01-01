import { TestOrganizationDataManager } from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { searchOrganizations } from './searchOrganizations';

describe.concurrent('searchOrganizations', () => {
  it('finds an organization by a word in its name', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestOrganizationDataManager(task.id, onTestFinished);
    const word = `orgsearch${randomUUID().replace(/[^a-f]/g, '')}`;
    const { organization } = await testData.createOrganization({
      organizationName: word,
    });

    const results = await searchOrganizations({ query: word });

    expect(results.map((result) => result.id)).toContain(organization.id);
  });

  it.each(['the', 'of the', '%%', 'a%'])(
    'returns no results instead of a database error for %j',
    async (query) => {
      await expect(searchOrganizations({ query })).resolves.toEqual([]);
    },
  );

  // A negated phrase parses to text ending in ')', where appending ':*' is
  // another tsquery syntax error.
  it.each(['-"foo bar"', 'foo -"bar baz"'])(
    'does not error for the negated phrase %j',
    async (query) => {
      await expect(searchOrganizations({ query })).resolves.toBeDefined();
    },
  );
});
