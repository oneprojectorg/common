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
  VisitorLocaleChooser: () => <div data-testid="visitor-locale-chooser" />,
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
vi.mock('@/components/CommonLogo', () => ({
  CommonLogo: () => <div data-testid="common-logo" />,
}));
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

const phases = [
  { phaseId: 'submit', slug: 'a1b2c3d4' },
  { phaseId: 'review', slug: 'e5f6a7b8' },
];

const seed = ({
  access = admin,
  status = ProcessStatus.PUBLISHED,
  currentStateId = 'review',
}: {
  access?: object;
  status?: string;
  currentStateId?: string | null;
} = {}) => {
  state.decisionProfile = {
    name: 'Community Fund',
    processInstance: {
      id: 'instance-1',
      status,
      access,
      currentStateId,
      phases,
    },
  };
};

const PinOffset = () => <p>Pinned at {useDecisionViewPinOffset()}px</p>;

const chrome = (hasProcessPage = true) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <DecisionViewChrome
      slug={SLUG}
      instanceId="instance-1"
      hasProcessPage={hasProcessPage}
      legacyHeader={<header data-testid="legacy-header" />}
    >
      <p>Proposals</p>
      <PinOffset />
    </DecisionViewChrome>
  </NextIntlClientProvider>
);

const renderChrome = (hasProcessPage = true) => render(chrome(hasProcessPage));

const title = () =>
  screen.getByRole('heading', { name: 'Community Fund', level: 2 });
const backLink = () => screen.getByRole('link', { name: 'Back' });
const editPhaseLink = () => screen.queryByRole('link', { name: 'Edit phase' });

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
    (hasProcessPage, skeleton) => {
      state.segment = null;
      render(
        <DecisionViewChrome
          slug={SLUG}
          instanceId="instance-1"
          hasProcessPage={hasProcessPage}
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

  it('gives an admin a way back, the process name and Edit phase on the current phase, in place of Settings', () => {
    renderChrome();

    expect(screen.queryByTestId('legacy-header')).toBeNull();
    expect(backLink().getAttribute('href')).toBe(`/en/decisions/${SLUG}`);
    expect(title()).toBeTruthy();
    expect(editPhaseLink()?.getAttribute('href')).toBe(
      `/en/decisions/${SLUG}/phase/e5f6a7b8`,
    );
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Toggle updates panel' }),
    ).toBeTruthy();
    expect(screen.getByTestId('account-menu')).toBeTruthy();
    expect(screen.getByTestId('visitor-locale-chooser')).toBeTruthy();
    expect(screen.queryByTestId('locale-chooser')).toBeNull();
    expect(screen.getByText('Proposals')).toBeTruthy();
  });

  it('gives the proposals page no app menu and no logo', () => {
    renderChrome();

    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull();
    expect(screen.queryByTestId('sidebar-nav')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
    expect(screen.queryByTestId('common-logo')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('gives an admin no Edit phase when the process has no current phase', () => {
    seed({ currentStateId: null });
    renderChrome();

    expect(editPhaseLink()).toBeNull();
  });

  it.each([ProcessStatus.DRAFT, ProcessStatus.COMPLETED])(
    'gives an admin Edit phase on a %s process with a current phase',
    (status) => {
      seed({ status });
      renderChrome();

      expect(editPhaseLink()?.getAttribute('href')).toBe(
        `/en/decisions/${SLUG}/phase/e5f6a7b8`,
      );
    },
  );

  it('gives an admin no Edit phase when the current phase matches none of the phases', () => {
    seed({ currentStateId: 'retired-phase' });
    renderChrome();

    expect(editPhaseLink()).toBeNull();
  });

  it('gives a participant a way back and the process name, but no Edit phase', () => {
    seed({ access: participant });
    renderChrome();

    expect(editPhaseLink()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Toggle updates panel' }),
    ).toBeTruthy();
    expect(backLink().getAttribute('href')).toBe(`/en/decisions/${SLUG}`);
    expect(title()).toBeTruthy();
  });

  it('gives a viewer who holds no role on the process the updates toggle', () => {
    seed({ access: { admin: false, read: false } });
    renderChrome();

    expect(
      screen.getByRole('button', { name: 'Toggle updates panel' }),
    ).toBeTruthy();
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
