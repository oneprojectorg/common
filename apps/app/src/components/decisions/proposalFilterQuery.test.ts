import { ProposalFilter, ProposalStatus } from '@op/api/encoders';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  buildQueryParams,
  isFilterActive,
  resolveFilters,
} from './proposalFilterQuery';
import {
  PROPOSAL_STATUS_VALUES,
  type ProposalFilterItem,
} from './proposalFilterQuery';

const MY_PROFILE = 'profile-1';

const items = (hasVoted: boolean, profileId?: string): ProposalFilterItem[] => [
  { id: ProposalFilter.ALL, label: 'All proposals' },
  {
    id: ProposalFilter.MY_PROPOSALS,
    label: 'My proposals',
    isDisabled: !profileId,
  },
  ...(hasVoted
    ? [
        {
          id: ProposalFilter.MY_BALLOT,
          label: 'My ballot',
          isDisabled: !profileId,
        },
      ]
    : []),
  { id: ProposalFilter.LIKED, label: 'Liked', isDisabled: !profileId },
  { id: ProposalFilter.REJECTED, label: 'Not advanced' },
];

const TERM_ID = 'term-1';

const withTerm = (hasVoted: boolean): ProposalFilterItem[] => [
  { id: ProposalFilter.MY_CATEGORY, label: 'Proposals in Ward 5' },
  ...items(hasVoted, MY_PROFILE),
];

const resolve = (
  overrides: Partial<Parameters<typeof resolveFilters>[0]> = {},
) =>
  resolveFilters({
    everyFilter: items(false, MY_PROFILE),
    tabsOwnAudience: true,
    pinnedFilter: undefined,
    filterParam: null,
    initialFilter: undefined,
    hasVoted: false,
    hasEnrolledTerm: false,
    statusParam: null,
    availableStatuses: ['all', 'not-advanced', 'liked'],
    ...overrides,
  });

describe('resolveFilters', () => {
  it('keeps the status filter out of the audience axis where tabs own it', () => {
    expect(resolve().availableFilters.map((item) => item.id)).toEqual([
      ProposalFilter.ALL,
      ProposalFilter.MY_PROPOSALS,
    ]);
  });

  it('offers every filter where the select is the only control', () => {
    expect(
      resolve({ tabsOwnAudience: false }).availableFilters.map(
        (item) => item.id,
      ),
    ).toContain(ProposalFilter.REJECTED);
  });

  it('reads a pre-split ?filter=rejected as the status axis', () => {
    const { proposalFilter, proposalStatus } = resolve({
      filterParam: ProposalFilter.REJECTED,
    });

    expect(proposalFilter).toBe(ProposalFilter.ALL);
    expect(proposalStatus).toBe('not-advanced');
  });

  it('lets an explicit status choice override the legacy link', () => {
    const { proposalStatus } = resolve({
      filterParam: ProposalFilter.REJECTED,
      statusParam: 'all',
    });

    expect(proposalStatus).toBe('all');
  });

  it('leaves ?filter=rejected alone where the select still offers it', () => {
    const { proposalFilter, proposalStatus } = resolve({
      tabsOwnAudience: false,
      filterParam: ProposalFilter.REJECTED,
    });

    expect(proposalFilter).toBe(ProposalFilter.REJECTED);
    expect(proposalStatus).toBe('all');
  });

  it('prefers a pinned filter over the URL', () => {
    expect(
      resolve({
        pinnedFilter: ProposalFilter.MY_PROPOSALS,
        filterParam: ProposalFilter.ALL,
      }).proposalFilter,
    ).toBe(ProposalFilter.MY_PROPOSALS);
  });

  it('falls back to all when the reader has no profile to filter on', () => {
    expect(
      resolve({
        everyFilter: items(false),
        filterParam: ProposalFilter.MY_PROPOSALS,
      }).proposalFilter,
    ).toBe(ProposalFilter.ALL);
  });

  it('falls back to all for a liked link from a signed-out reader', () => {
    expect(
      resolve({
        everyFilter: items(false),
        filterParam: ProposalFilter.LIKED,
        tabsOwnAudience: false,
      }).proposalFilter,
    ).toBe(ProposalFilter.ALL);
  });

  it('falls back to all statuses for a liked link from a signed-out reader', () => {
    expect(
      resolve({
        statusParam: 'liked',
        availableStatuses: ['all', 'not-advanced'],
      }).proposalStatus,
    ).toBe('all');
  });

  it('reads Liked from the status axis where tabs own the audience', () => {
    expect(resolve({ statusParam: 'liked' }).proposalStatus).toBe('liked');
  });

  it('falls back to all for a ballot link from someone who has not voted', () => {
    expect(
      resolve({ filterParam: ProposalFilter.MY_BALLOT }).proposalFilter,
    ).toBe(ProposalFilter.ALL);
  });

  it('defaults to the ballot once the reader has voted', () => {
    expect(
      resolve({ everyFilter: items(true, MY_PROFILE), hasVoted: true })
        .proposalFilter,
    ).toBe(ProposalFilter.MY_BALLOT);
  });

  it('puts the term tab first where tabs own the audience', () => {
    expect(
      resolve({ everyFilter: withTerm(false), hasEnrolledTerm: true })
        .availableFilters[0]?.id,
    ).toBe(ProposalFilter.MY_CATEGORY);
  });

  it('defaults an enrolled voter who has not voted to their term', () => {
    expect(
      resolve({ everyFilter: withTerm(false), hasEnrolledTerm: true })
        .proposalFilter,
    ).toBe(ProposalFilter.MY_CATEGORY);
  });

  it('keeps the ballot as the default once an enrolled voter has voted', () => {
    expect(
      resolve({
        everyFilter: withTerm(true),
        hasEnrolledTerm: true,
        hasVoted: true,
      }).proposalFilter,
    ).toBe(ProposalFilter.MY_BALLOT);
  });

  it('lets ?filter= override the term default', () => {
    expect(
      resolve({
        everyFilter: withTerm(false),
        hasEnrolledTerm: true,
        filterParam: ProposalFilter.ALL,
      }).proposalFilter,
    ).toBe(ProposalFilter.ALL);
  });

  it('round-trips ?filter=my-category for an enrolled voter', () => {
    expect(
      resolve({
        everyFilter: withTerm(true),
        hasEnrolledTerm: true,
        hasVoted: true,
        filterParam: ProposalFilter.MY_CATEGORY,
      }).proposalFilter,
    ).toBe(ProposalFilter.MY_CATEGORY);
  });

  it('falls back to all for a term link from someone not enrolled', () => {
    expect(
      resolve({ filterParam: ProposalFilter.MY_CATEGORY }).proposalFilter,
    ).toBe(ProposalFilter.ALL);
  });
});

const build = (
  overrides: Partial<Parameters<typeof buildQueryParams>[0]> = {},
) =>
  buildQueryParams({
    instanceId: 'instance-1',
    phase: undefined,
    currentProfileId: MY_PROFILE,
    categories: [],
    search: '',
    sortOrder: 'newest',
    filter: ProposalFilter.ALL,
    status: 'all',
    ...overrides,
  });

describe('buildQueryParams', () => {
  it('scopes the term tab to the enrolled term', () => {
    expect(
      build({ filter: ProposalFilter.MY_CATEGORY, enrolledTermId: TERM_ID })
        .categoryIds,
    ).toEqual([TERM_ID]);
  });

  it('ignores category picks on the term tab', () => {
    expect(
      build({
        filter: ProposalFilter.MY_CATEGORY,
        enrolledTermId: TERM_ID,
        categories: ['other-term'],
      }).categoryIds,
    ).toEqual([TERM_ID]);
  });

  it('keeps category picks on every other tab', () => {
    expect(
      build({ enrolledTermId: TERM_ID, categories: ['other-term'] })
        .categoryIds,
    ).toEqual(['other-term']);
  });

  it('applies both axes at once', () => {
    const params = build({
      filter: ProposalFilter.MY_PROPOSALS,
      status: 'not-advanced',
    });

    expect(params.submittedByProfileId).toBe(MY_PROFILE);
    expect(params.notAdvanced).toBe(true);
  });

  it('applies the status axis on its own', () => {
    const params = build({ status: 'not-advanced' });

    expect(params.submittedByProfileId).toBeUndefined();
    expect(params.notAdvanced).toBe(true);
    expect(params.status).toBeUndefined();
  });

  it('maps the Not advanced filter to the status axis', () => {
    const params = build({ filter: ProposalFilter.REJECTED });

    expect(params.notAdvanced).toBe(true);
  });

  it('keeps the All list to the current phase', () => {
    expect(build().notAdvanced).toBeUndefined();
    expect(build({ filter: ProposalFilter.MY_PROPOSALS }).notAdvanced).toBe(
      undefined,
    );
  });

  it('filters the results phase by rejection, which spans every phase already', () => {
    const params = build({ phase: 'results', status: 'not-advanced' });

    expect(params.notAdvanced).toBeUndefined();
    expect(params.status).toBe(ProposalStatus.REJECTED);
  });

  it('sends the ballot as its own param', () => {
    const params = build({ filter: ProposalFilter.MY_BALLOT });

    expect(params.votedByProfileId).toBe(MY_PROFILE);
    expect(params.submittedByProfileId).toBeUndefined();
  });

  it("asks for the reader's own likes", () => {
    const params = build({ filter: ProposalFilter.LIKED });

    expect(params.likedByProfileId).toBe(MY_PROFILE);
    expect(build({ status: 'liked' }).likedByProfileId).toBe(MY_PROFILE);
    expect(params.submittedByProfileId).toBeUndefined();
    expect(params.votedByProfileId).toBeUndefined();
  });

  it('ignores a profile-bound filter with no profile', () => {
    expect(
      build({
        filter: ProposalFilter.MY_PROPOSALS,
        currentProfileId: undefined,
      }).submittedByProfileId,
    ).toBeUndefined();
    expect(
      build({ filter: ProposalFilter.LIKED, currentProfileId: undefined })
        .likedByProfileId,
    ).toBeUndefined();
  });

  it('omits an untouched category and a blank search', () => {
    const params = build();

    expect(params.categoryIds).toBeUndefined();
    expect(params.search).toBeUndefined();
  });

  it('carries the ticked categories and a typed search', () => {
    const params = build({ categories: ['cat-1', 'cat-2'], search: 'bike' });

    expect(params.categoryIds).toEqual(['cat-1', 'cat-2']);
    expect(params.search).toBe('bike');
  });

  it('maps the sort order onto the query direction', () => {
    expect(build().dir).toBe('desc');
    expect(build({ sortOrder: 'oldest' }).dir).toBe('asc');
  });
});

describe('isFilterActive', () => {
  it('is false for the untouched phase set', () => {
    expect(isFilterActive(build())).toBe(false);
  });

  it('is true for each axis on its own', () => {
    expect(isFilterActive(build({ search: 'bike' }))).toBe(true);
    expect(isFilterActive(build({ categories: ['cat-1'] }))).toBe(true);
    expect(isFilterActive(build({ status: 'not-advanced' }))).toBe(true);
    expect(isFilterActive(build({ filter: ProposalFilter.MY_PROPOSALS }))).toBe(
      true,
    );
    expect(isFilterActive(build({ filter: ProposalFilter.LIKED }))).toBe(true);
  });

  it('ignores the sort order, which reorders rather than narrows', () => {
    expect(isFilterActive(build({ sortOrder: 'oldest' }))).toBe(false);
  });
});

describe('isFilterActive with a pinned audience', () => {
  it('reports no clearable filter when only the pinned tab narrows the list', () => {
    const params = build({ filter: ProposalFilter.MY_PROPOSALS });

    expect(isFilterActive(params)).toBe(true);
    expect(isFilterActive(params, { ignoreAudience: true })).toBe(false);
  });

  it('lets the reader clear Liked picked from the status axis', () => {
    expect(
      isFilterActive(build({ status: 'liked' }), { ignoreAudience: true }),
    ).toBe(true);
  });

  it('still reports the axes the reader can clear', () => {
    const params = build({
      filter: ProposalFilter.MY_PROPOSALS,
      status: 'not-advanced',
    });

    expect(isFilterActive(params, { ignoreAudience: true })).toBe(true);
  });
});

describe('buildQueryParams properties', () => {
  const idArbitrary = fc.constantFrom('term-1', 'term-2', 'cat-a', 'cat-b');

  const inputArbitrary = fc.record({
    instanceId: fc.uuid(),
    phase: fc.constantFrom<'results' | undefined>('results', undefined),
    currentProfileId: fc.option(fc.constant(MY_PROFILE), { nil: undefined }),
    categories: fc.uniqueArray(idArbitrary, { maxLength: 3 }),
    search: fc.constantFrom('', 'park', 'زراعة'),
    sortOrder: fc.constantFrom('newest', 'oldest'),
    status: fc.constantFrom(...PROPOSAL_STATUS_VALUES),
  });

  const otherFilterArbitrary = fc.constantFrom(
    ...Object.values(ProposalFilter).filter(
      (filter) => filter !== ProposalFilter.MY_CATEGORY,
    ),
  );

  // An empty id is how an unenrolled voter reaches the builder, as is none.
  const noTermArbitrary = fc.constantFrom<string | undefined>(undefined, '');

  it('given the term tab and an enrolled term, then the query is scoped to exactly that term whatever categories are picked', () => {
    fc.assert(
      fc.property(inputArbitrary, idArbitrary, (input, enrolledTermId) => {
        expect(
          buildQueryParams({
            ...input,
            filter: ProposalFilter.MY_CATEGORY,
            enrolledTermId,
          }).categoryIds,
        ).toEqual([enrolledTermId]);
      }),
    );
  });

  it('given the term tab and no enrolled term, then the query carries the picked categories, and none when nothing is picked', () => {
    fc.assert(
      fc.property(inputArbitrary, noTermArbitrary, (input, enrolledTermId) => {
        expect(
          buildQueryParams({
            ...input,
            filter: ProposalFilter.MY_CATEGORY,
            enrolledTermId,
          }).categoryIds,
        ).toEqual(input.categories.length > 0 ? input.categories : undefined);
      }),
    );
  });

  it('given any other filter, then the query carries the picked categories whatever the enrolled term, and none when nothing is picked', () => {
    fc.assert(
      fc.property(
        inputArbitrary,
        otherFilterArbitrary,
        fc.oneof(noTermArbitrary, idArbitrary),
        (input, filter, enrolledTermId) => {
          const params = buildQueryParams({ ...input, filter, enrolledTermId });

          expect(params.categoryIds).toEqual(
            input.categories.length > 0 ? input.categories : undefined,
          );
          expect('categoryIds' in params).toBe(input.categories.length > 0);
        },
      ),
    );
  });

  it('given any filter, then the enrolled term and the category picks change nothing but categoryIds', () => {
    fc.assert(
      fc.property(
        inputArbitrary,
        fc.constantFrom(...Object.values(ProposalFilter)),
        fc.oneof(noTermArbitrary, idArbitrary),
        (input, filter, enrolledTermId) => {
          const withTerm = buildQueryParams({
            ...input,
            filter,
            enrolledTermId,
          });
          const without = buildQueryParams({
            ...input,
            categories: [],
            filter,
          });

          // `toEqual` treats an undefined key as absent.
          expect({ ...withTerm, categoryIds: undefined }).toEqual({
            ...without,
            categoryIds: undefined,
          });
        },
      ),
    );
  });
});
