// @vitest-environment jsdom
import { dynamicImportsSettled } from '@/testing/nextDynamic';
import type { AppRouter } from '@op/api';
import { trpc } from '@op/api/client';
import { ProcessStatus } from '@op/api/encoders';
import {
  type ChannelName,
  Channels,
  queryChannelRegistry,
} from '@op/common/realtime';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { QueryInvalidationSubscriber } from '../../QueryInvalidationSubscriber';
import { ProcessAdminOverview } from './ProcessAdminOverview';

vi.mock('next/dynamic', () => import('@/testing/nextDynamic'));
beforeAll(dynamicImportsSettled);

const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({
    prefetch: () => {},
    push: () => {},
    refresh: () => {},
    replace,
  }),
  usePathname: () => '/',
}));
vi.mock('@op/supabase/client', () => ({
  createSBBrowserClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  }),
}));
vi.mock('@op/realtime/client', () => ({ RealtimeManager: {} }));
vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({
    user: { currentProfile: { id: 'viewer-profile' }, isAnonymous: false },
  }),
}));
vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));
vi.mock('@/hooks/useCanLinkToProfile', () => ({
  useCanLinkToProfile: () => false,
}));
vi.mock('nuqs', () => ({ useQueryState: () => [null, vi.fn()] }));
vi.mock('../panelState', () => ({
  useDecisionPanelState: () => ({
    panel: null,
    isAddingResource: false,
    openPanel: () => {},
  }),
}));
vi.mock('@/components/SidebarNav', () => ({ SidebarNav: () => null }));
vi.mock('@op/logging/client', () => ({ logger: { error: vi.fn() } }));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: () => {} }),
}));

const DRAFT_SLUG = '3f2c9b1e-draft';
const LIVE_SLUG = 'community-fund';
const CHANNEL = Channels.decisionInstance('instance-1');

const phase = {
  id: 'row-submit',
  slug: 'a1b2c3d4',
  phaseId: 'submit',
  name: 'Submit',
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2026-01-31T00:00:00.000Z',
};

const decisionProfile = {
  id: 'profile-1',
  name: 'Community Fund',
  slug: DRAFT_SLUG,
  processInstance: {
    id: 'instance-1',
    profileId: 'profile-1',
    status: ProcessStatus.DRAFT,
    description: 'A fund for neighbourhood projects',
    currentStateId: null,
    steward: null,
    owner: null,
    phases: [phase],
    access: { admin: true, read: true },
    instanceData: { phases: [phase], config: { isPrivate: false } },
  },
};

interface Request {
  path: string;
  input: unknown;
  isAfterPublish: boolean;
  outcome?: 'ok' | 'not found';
}

const server = { requests: [] as Request[], isPublished: false };

/** Answers as the API would, and registers channels as `createChannelRegistrationLink` does with the server's channel header. */
const serverLink: TRPCLink<AppRouter> =
  () =>
  ({ op }) =>
    observable((observer) => {
      const request: Request = {
        path: op.path,
        input: op.input,
        isAfterPublish: server.isPublished,
      };
      server.requests.push(request);
      const answer = (data: unknown, channels: ChannelName[]) => {
        request.outcome = 'ok';
        if (op.type === 'query') {
          queryChannelRegistry.registerQuery({
            queryKey: [op.path.split('.'), { input: op.input }],
            channels,
          });
        } else {
          queryChannelRegistry.registerMutation({
            channels,
            mutationId: crypto.randomUUID(),
          });
        }
        observer.next({ result: { type: 'data', data } });
        observer.complete();
      };

      if (
        JSON.stringify(op.input ?? null).includes(DRAFT_SLUG) &&
        server.isPublished
      ) {
        request.outcome = 'not found';
        observer.error(TRPCClientError.from(new Error('Decision not found')));
        return;
      }
      switch (op.path) {
        case 'decision.getDecisionBySlug':
          return answer(decisionProfile, [CHANNEL]);
        case 'decision.getPhaseFormSchemas':
          return answer({ formSchemas: [] }, [CHANNEL]);
        case 'resources.list':
        case 'account.getUserProfiles':
          return answer({ items: [], next: null }, []);
        case 'decision.updateDecisionInstance':
          server.isPublished = true;
          return answer(
            {
              ...decisionProfile,
              slug: LIVE_SLUG,
              processInstance: {
                ...decisionProfile.processInstance,
                status: ProcessStatus.PUBLISHED,
              },
              didPublish: true,
            },
            [CHANNEL],
          );
        default:
          observer.error(
            TRPCClientError.from(new Error(`Unexpected call: ${op.path}`)),
          );
      }
    });

const renderDraftPage = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  const trpcClient = trpc.createClient({ links: [serverLink] });
  const wrap = (children: ReactNode) => (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <QueryInvalidationSubscriber />
        <NextIntlClientProvider locale="en" messages={en}>
          {children}
        </NextIntlClientProvider>
      </QueryClientProvider>
    </trpc.Provider>
  );

  return render(
    wrap(
      <ProcessAdminOverview
        slug={DRAFT_SLUG}
        isOpen={false}
        aboutSlot={null}
      />,
    ),
  );
};

afterEach(() => {
  cleanup();
  server.requests = [];
  server.isPublished = false;
});

describe('launching from the draft page', () => {
  it('keeps the live dialog up when the realtime refetch of the retired slug fails', async () => {
    const user = userEvent.setup();
    renderDraftPage();

    const launch = await screen.findByRole('button', {
      name: 'Launch process',
    });
    await waitFor(() =>
      expect(launch.getAttribute('aria-disabled')).toBe('false'),
    );
    await user.click(launch);
    const dialog = screen.getByRole('dialog', { name: 'Launch process' });
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    await waitFor(() =>
      expect(
        server.requests.some(
          (request) =>
            request.isAfterPublish && request.outcome === 'not found',
        ),
      ).toBe(true),
    );

    const afterPublish = server.requests.filter(
      (request) => request.isAfterPublish,
    );
    expect(
      afterPublish
        .filter((request) => request.outcome === 'not found')
        .map((request) => request.path),
    ).toEqual(['decision.getDecisionBySlug']);
    expect(
      afterPublish.filter((request) => request.outcome === undefined),
    ).toEqual([]);
    expect(
      await screen.findByRole(
        'dialog',
        { name: 'Your process is live' },
        { timeout: 2000 },
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Launch process', hidden: true }),
    ).toBeTruthy();
    expect(screen.queryByText(/couldn't load/i)).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );
    await waitFor(
      () =>
        expect(replace.mock.calls[0]?.[0]).toBe(`/en/decisions/${LIVE_SLUG}`),
      { timeout: 2500 },
    );
  }, 10_000);
});
