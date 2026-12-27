// @vitest-environment jsdom
import type {
  ProcessWithUnconvertedProposals,
  StewardshipAsk,
} from '@op/api/encoders';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { HomeNeedsAction } from './HomeNeedsAction';

const mocks = vi.hoisted(() => ({
  isFlagOn: true,
  processes: [] as ProcessWithUnconvertedProposals[],
  asks: [] as StewardshipAsk[],
  useSuspenseQueries: vi.fn(),
  acceptMutate: vi.fn(),
  removeMutate: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: () => mocks.isFlagOn,
}));

vi.mock('posthog-js', () => ({ default: { capture: mocks.capture } }));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useSuspenseQueries: (...args: unknown[]) => {
      mocks.useSuspenseQueries(...args);
      return [
        [
          { items: mocks.processes, next: null },
          { items: mocks.asks, next: null },
        ],
      ];
    },
    useUtils: () => ({
      projects: { listStewardshipAsks: { invalidate: vi.fn() } },
    }),
    projects: {
      acceptStewardships: {
        useMutation: () => ({ mutate: mocks.acceptMutate, isPending: false }),
      },
      removeStewards: {
        useMutation: () => ({ mutate: mocks.removeMutate, isPending: false }),
      },
    },
  },
}));

const profile = (name: string) => ({
  id: `${name.toLowerCase().replaceAll(' ', '-')}-profile`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  type: 'org',
  avatarImage: null,
});

const ask: StewardshipAsk = {
  id: 'ask-1',
  project: { id: 'project-1', name: 'Shade Trees', slug: 'shade-trees' },
  stewardProfile: profile('Tool Library'),
  askerOrganization: profile('Parks Group'),
  askedAt: new Date().toISOString(),
};

const process: ProcessWithUnconvertedProposals = {
  processInstanceId: 'process-1',
  name: 'Spring Budget',
  slug: 'spring-budget',
  heroImage: null,
  unconvertedProposalCount: 3,
  selectedAt: new Date().toISOString(),
};

const renderSection = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <HomeNeedsAction />
    </NextIntlClientProvider>,
  );

describe('HomeNeedsAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isFlagOn = true;
    mocks.processes = [];
    mocks.asks = [];
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders nothing and sends no request while the flag is off', () => {
    mocks.isFlagOn = false;
    mocks.asks = [ask];

    const { container } = renderSection();

    expect(container.textContent).toBe('');
    expect(mocks.useSuspenseQueries).not.toHaveBeenCalled();
  });

  it('renders no section when there is no row', () => {
    const { container } = renderSection();

    expect(container.textContent).toBe('');
  });

  it('shows a process with proposals that have no project, and tracks Set up projects', () => {
    mocks.processes = [process];

    renderSection();

    expect(
      screen.getByRole('heading', { name: 'Needs your action' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Spring Budget' }).getAttribute('href'),
    ).toContain('/decisions/spring-budget/current');
    expect(
      screen.getByText('3 selected proposals have no project yet'),
    ).toBeTruthy();

    const setUp = screen.getByRole('link', { name: 'Set up projects' });
    expect(setUp.getAttribute('href')).toContain(
      '/decisions/spring-budget/current',
    );

    fireEvent.click(setUp);

    expect(mocks.capture).toHaveBeenCalledWith(
      'process_projects_setup_selected',
      {
        process_instance_id: 'process-1',
        unconverted_proposal_count: 3,
        source: 'home',
      },
    );
  });

  it('says how long ago a row came in, in words', () => {
    const MILLISECONDS_PER_DAY = 86_400_000;
    mocks.processes = [
      {
        ...process,
        selectedAt: new Date(
          Date.now() - 35 * MILLISECONDS_PER_DAY,
        ).toISOString(),
      },
    ];

    renderSection();

    expect(screen.getByText('1 month ago')).toBeTruthy();
  });

  it('accepts an ask, confirms it in the row, then drops the row', () => {
    vi.useFakeTimers();
    mocks.asks = [ask];
    mocks.acceptMutate.mockImplementation((_, options) => {
      mocks.asks = [];
      options.onSuccess();
    });

    renderSection();

    expect(screen.getByText('Parks Group')).toBeTruthy();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'P' &&
          element.textContent ===
            'Asked Tool Library to co-steward Shade Trees',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));

    expect(mocks.acceptMutate).toHaveBeenCalledWith(
      { projectId: 'project-1', stewardProfileIds: ['tool-library-profile'] },
      expect.anything(),
    );
    const confirmation = screen.getByText(
      (_, element) =>
        element?.tagName === 'SPAN' &&
        element.textContent === 'Tool Library now co-stewards Shade Trees.',
    );
    expect(confirmation.closest('[aria-live="polite"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(1800);
    });
    act(() => {
      vi.advanceTimersByTime(1800);
    });

    expect(screen.queryByText('Parks Group')).toBeNull();
    expect(
      screen.queryByRole('heading', { name: 'Needs your action' }),
    ).toBeNull();
  });

  it('declines an ask and confirms it in the row', () => {
    mocks.asks = [ask];
    mocks.removeMutate.mockImplementation((_, options) => {
      mocks.asks = [];
      options.onSuccess();
    });

    renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    expect(mocks.removeMutate).toHaveBeenCalledWith(
      { projectId: 'project-1', stewardProfileIds: ['tool-library-profile'] },
      expect.anything(),
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent ===
            'Declined. Tool Library will not steward Shade Trees.',
      ),
    ).toBeTruthy();
  });
});
