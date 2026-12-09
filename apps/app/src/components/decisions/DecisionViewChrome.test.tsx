// @vitest-environment jsdom
import { ProcessStatus } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import {
  DecisionOverviewLoading,
  DecisionViewChrome,
} from './DecisionViewChrome';
import { useDecisionViewPinOffset } from './decisionViewPinOffset';

const state = vi.hoisted(() => {
  const value: {
    segment: string | null;
    user: unknown;
    decisionProfile: unknown;
  } = { segment: 'current', user: null, decisionProfile: null };
  return value;
});
const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
const { capture } = posthog;

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSelectedLayoutSegment: () => state.segment,
  useRouter: () => ({ prefetch: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));
vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({ user: state.user }),
}));
vi.mock('./ProcessAdmin/useProcessAdminDecision', () => ({
  useProcessAdminDecision: () => {
    if (state.decisionProfile instanceof Error) {
      throw state.decisionProfile;
    }
    return [state.decisionProfile];
  },
}));
vi.mock('posthog-js/react', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  usePostHog: () => posthog,
}));
vi.mock('./ProcessAdmin/ProcessAdminSettingsDialog', () => ({
  ProcessAdminSettingsDialog: () => <button type="button">Settings</button>,
}));
vi.mock('./DecisionUpdatesToggle', () => ({
  DecisionUpdatesToggle: () => (
    <button type="button">Toggle updates panel</button>
  ),
}));
vi.mock('@/components/SidebarNav', () => ({
  SidebarNav: () => <nav data-testid="sidebar-nav" />,
}));
vi.mock('@/components/LocaleChooser', () => ({
  LocaleChooser: () => <div data-testid="locale-chooser" />,
}));
vi.mock('@/components/SiteHeader/UserAvatarMenu', () => ({
  UserAvatarMenu: () => <div data-testid="account-menu" />,
}));
vi.mock('nuqs', () => ({ useQueryState: () => [null, vi.fn()] }));
vi.mock('@/hooks/useClaimAccount', () => ({
  getClaimEmailErrorMessage: () => '',
  getClaimPhoneErrorMessage: () => '',
  getOnboardingPath: () => '/',
  goToOnboarding: () => {},
  useClaimAccount: () => ({}),
}));
vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));
vi.mock('@op/supabase/client', () => ({ createSBBrowserClient: () => ({}) }));
vi.mock('./ProcessAdmin/ProcessAdminOverviewSkeleton', () => ({
  ProcessAdminOverviewSkeleton: () => <div data-testid="process-skeleton" />,
}));
vi.mock('@/components/skeletons/DecisionSkeleton', () => ({
  DecisionContentSkeleton: () => <div data-testid="old-overview-skeleton" />,
}));

const SLUG = 'community-fund';
const member = { currentProfile: { id: 'viewer-profile' }, isAnonymous: false };
const admin = { admin: true, read: true };
const participant = { admin: false, read: true };

const seed = ({
  access = admin,
  status = ProcessStatus.PUBLISHED,
}: {
  access?: object;
  status?: string;
} = {}) => {
  state.decisionProfile = {
    name: 'Community Fund',
    processInstance: { id: 'instance-1', status, access },
  };
};

const PinOffset = () => <p>Pinned at {useDecisionViewPinOffset()}px</p>;

const chrome = (hasProcessTopBar = true) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <DecisionViewChrome
      slug={SLUG}
      instanceId="instance-1"
      hasProcessTopBar={hasProcessTopBar}
      legacyHeader={<header data-testid="legacy-header" />}
    >
      <p>Proposals</p>
      <PinOffset />
    </DecisionViewChrome>
  </NextIntlClientProvider>
);

const renderChrome = (hasProcessTopBar = true) =>
  render(chrome(hasProcessTopBar));

const backLink = () =>
  screen.getByRole('heading', { name: 'Community Fund', level: 2 });

beforeEach(() => {
  state.segment = 'current';
  state.user = member;
  seed();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('DecisionViewChrome', () => {
  it('leaves the overview to the process page, which brings its own top bar', () => {
    state.segment = null;
    renderChrome();

    expect(screen.queryByTestId('legacy-header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull();
    expect(screen.getByText('Proposals')).toBeTruthy();
  });

  it('keeps the old header on the overview for a viewer without the process page', () => {
    state.segment = null;
    renderChrome(false);

    expect(screen.getByTestId('legacy-header')).toBeTruthy();
    expect(screen.getByText('Proposals')).toBeTruthy();
  });

  it.each([
    [true, 'process-skeleton'],
    [false, 'old-overview-skeleton'],
  ])(
    'loads the overview in the shape of the page the viewer gets (process page: %s)',
    (hasProcessTopBar, skeleton) => {
      state.segment = null;
      render(
        <DecisionViewChrome
          slug={SLUG}
          instanceId="instance-1"
          hasProcessTopBar={hasProcessTopBar}
          legacyHeader={<header data-testid="legacy-header" />}
        >
          <DecisionOverviewLoading />
        </DecisionViewChrome>,
      );

      expect(screen.getByTestId(skeleton)).toBeTruthy();
    },
  );

  it('keeps the old header on the proposals page for a viewer without the new bar', () => {
    renderChrome(false);

    expect(screen.getByTestId('legacy-header')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull();
  });

  it('gives an admin of a live process the process bar, Settings and a way back to the overview', () => {
    renderChrome();

    expect(screen.queryByTestId('legacy-header')).toBeNull();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Toggle updates panel' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.getByTestId('sidebar-nav')).toBeTruthy();
    expect(screen.getByTestId('account-menu')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Community Fund' }).getAttribute('href'),
    ).toBe(`/en/decisions/${SLUG}`);
    expect(backLink()).toBeTruthy();
    expect(screen.getByText('Proposals')).toBeTruthy();
  });

  it.each([ProcessStatus.DRAFT, ProcessStatus.COMPLETED])(
    'gives an admin of a %s process no Settings',
    (status) => {
      seed({ status });
      renderChrome();

      expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    },
  );

  it('gives a participant no Settings and a way back to the overview', () => {
    seed({ access: participant });
    renderChrome();

    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Toggle updates panel' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Community Fund' }).getAttribute('href'),
    ).toBe(`/en/decisions/${SLUG}`);
  });

  it('hides the updates toggle from a viewer who cannot read updates', () => {
    seed({ access: { admin: false, read: false } });
    renderChrome();

    expect(
      screen.queryByRole('button', { name: 'Toggle updates panel' }),
    ).toBeNull();
  });

  it('keeps a signed-in member on their account menu on a public process', () => {
    seed({ access: { ...participant, submitProposals: true } });
    renderChrome();

    expect(screen.getByTestId('account-menu')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
  });

  it('records one page view across moves between the overview and the proposals page', () => {
    state.segment = null;
    const { rerender } = renderChrome();
    state.segment = 'current';
    rerender(chrome());
    state.segment = null;
    rerender(chrome());

    expect(screen.queryByTestId('legacy-header')).toBeNull();
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(
      'process_viewed',
      expect.objectContaining({ process_id: 'instance-1' }),
    );
  });

  it('records one page view for a viewer on the old header', () => {
    state.segment = null;
    const { rerender } = renderChrome(false);
    state.segment = 'current';
    rerender(chrome(false));

    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('pins the filter bar under the floating toggle only on the old header', () => {
    const { unmount } = renderChrome(false);
    expect(screen.getByText('Pinned at 56px')).toBeTruthy();
    unmount();

    renderChrome();
    expect(screen.getByText('Pinned at 0px')).toBeTruthy();
  });

  it('falls back to the old header when the process cannot be read', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    state.decisionProfile = new Error('getDecisionBySlug failed');
    renderChrome();

    expect(screen.getByTestId('legacy-header')).toBeTruthy();
    expect(screen.getByText('Proposals')).toBeTruthy();
  });
});
