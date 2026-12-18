// @vitest-environment jsdom
import { ProcessStatus } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { AllDecisions } from './index';

const VIEWER_PROFILE_ID = 'invited-admin-profile';

// The server returns only decisions the viewer is a profileUser on; this
// fake holds that set and applies the `status` and `ownerProfileId` filters.
const ALL_DECISIONS = [
  {
    id: 'draft-profile',
    name: 'Draft Fund',
    status: 'draft',
    ownerProfileId: 'creator-profile',
  },
  {
    id: 'completed-profile',
    name: 'Completed Fund',
    status: 'completed',
    ownerProfileId: 'creator-profile',
  },
];
let decisions = ALL_DECISIONS;
const firstProcess = { isEligible: true };

const listDecisionProfiles = ({
  status,
  ownerProfileId,
}: {
  status?: string[];
  ownerProfileId?: string;
}) => ({
  items: decisions.filter(
    (decision) =>
      (!status || status.includes(decision.status)) &&
      (!ownerProfileId || decision.ownerProfileId === ownerProfileId),
  ),
  next: null,
});

const suspenseQueries = {
  decision: {
    listDecisionProfiles,
    getFirstProcessPrompt: () => ({ isEligible: firstProcess.isEligible }),
  },
};

vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: (
      build: (queries: typeof suspenseQueries) => unknown[],
    ) => [build(suspenseQueries)],
    decision: {
      listDecisionProfiles: {
        useSuspenseInfiniteQuery: (input: { status?: string[] }) => [
          { pages: [listDecisionProfiles(input)] },
          { fetchNextPage: vi.fn(), hasNextPage: false },
        ],
      },
    },
  },
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({
    user: { profileId: VIEWER_PROFILE_ID, currentProfile: { id: 'org' } },
  }),
}));

vi.mock('@op/hooks', () => ({
  useInfiniteScroll: () => ({ ref: vi.fn(), shouldShowTrigger: false }),
}));

vi.mock('../FirstProcess/FirstProcessCard', () => ({
  FirstProcessCard: () => <div>Create a process card</div>,
}));

vi.mock('../DecisionListItem', () => ({
  DecisionListItem: ({ item }: { item: { name: string } }) => (
    <div>{item.name}</div>
  ),
}));

const renderAllDecisions = (tab?: string) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AllDecisions />
    </NextIntlClientProvider>,
    { wrapper: withNuqsTestingAdapter({ searchParams: tab ? { tab } : {} }) },
  );

describe('AllDecisions', () => {
  afterEach(() => {
    cleanup();
    decisions = ALL_DECISIONS;
    firstProcess.isEligible = true;
  });

  it('shows an invited admin the draft they did not create in Drafts', () => {
    renderAllDecisions('drafts');

    expect(
      screen.getByRole('tab', { name: en.decisions.draftsFilter }),
    ).toBeTruthy();
    expect(screen.getByText('Draft Fund')).toBeTruthy();
    expect(screen.queryByText('Completed Fund')).toBeNull();
  });

  it('shows an invited admin the completed process in Completed', () => {
    renderAllDecisions(ProcessStatus.COMPLETED);

    expect(screen.getByText('Completed Fund')).toBeTruthy();
    expect(screen.queryByText('Draft Fund')).toBeNull();
  });

  it('opens on Active when there is a completed process to see', () => {
    renderAllDecisions();

    expect(
      screen
        .getByRole('tab', { name: en.decisions.activeFilter })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('opens on Drafts when Active and Completed are both empty', () => {
    decisions = ALL_DECISIONS.filter(({ status }) => status === 'draft');
    renderAllDecisions();

    expect(
      screen
        .getByRole('tab', { name: en.decisions.draftsFilter })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByText('Draft Fund')).toBeTruthy();
  });

  it('offers the create card in Drafts to someone with no drafts', () => {
    decisions = ALL_DECISIONS.filter(({ status }) => status !== 'draft');
    renderAllDecisions('drafts');

    expect(screen.getByText('Create a process card')).toBeTruthy();
  });

  it('hides the create card from someone who has run a process before', () => {
    decisions = ALL_DECISIONS.filter(({ status }) => status !== 'draft');
    firstProcess.isEligible = false;
    renderAllDecisions('drafts');

    expect(screen.queryByText('Create a process card')).toBeNull();
    expect(
      screen.queryByRole('tab', { name: en.decisions.draftsFilter }),
    ).toBeNull();
  });
});
