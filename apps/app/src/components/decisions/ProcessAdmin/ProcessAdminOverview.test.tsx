// @vitest-environment jsdom
import {
  dynamicImportsSettled,
  holdDynamicImports,
} from '@/testing/nextDynamic';
import { type DecisionAccess, ProcessStatus } from '@op/api/encoders';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps, ReactNode } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { DecisionTranslationProvider } from '../DecisionTranslationContext';
import { ProcessAdminOverview } from './ProcessAdminOverview';

const {
  query,
  updateInstance,
  createPhase,
  utils,
  toast,
  logger,
  listeners,
  useSyncExternalStore,
} = await vi.hoisted(async () => {
  const { useEffect, useRef, useState, useSyncExternalStore } =
    await import('react');
  const query: {
    decisionProfile: unknown;
    // What the launched process's new address serves.
    liveProfile: unknown;
    resources: unknown[];
    userProfiles: { id: string; name: string }[];
    error: Error | null;
    // The form each phase resolves to on the server, by phase key.
    forms: Record<string, object>;
    formsError: Error | null;
    formRequests: unknown[];
  } = {
    decisionProfile: null,
    liveProfile: null,
    resources: [],
    userProfiles: [],
    error: null,
    forms: {},
    formsError: null,
    formRequests: [],
  };

  const listeners = new Set<() => void>();

  const utils = {
    // Applies the updater and re-renders subscribers, as the query cache would.
    setData: vi.fn((_input: unknown, update: (current: unknown) => unknown) => {
      query.decisionProfile = update(query.decisionProfile);
      listeners.forEach((listener) => listener());
    }),
    invalidate: vi.fn(
      async (_input: unknown, _filters?: unknown, _options?: unknown) => {},
    ),
    invalidateList: vi.fn(async () => {}),
    prefetch: vi.fn(async (_input: { slug: string }) => {}),
    ensureData: vi.fn(async (_input: { slug: string }) => query.liveProfile),
    getData: vi.fn((_input: { slug: string }) => query.decisionProfile),
  };
  const toast = { success: vi.fn(), error: vi.fn() };
  const logger = { error: vi.fn() };

  interface Callbacks {
    onSuccess?: (saved: unknown, input: unknown) => unknown;
    onError?: (error: Error) => unknown;
    onSettled?: (saved: unknown, error: Error | null) => unknown;
  }

  /** A mutation mock whose latest save stays pending, per hook instance, until the test settles it with `succeed` or `fail`. */
  const pendingMutation = () => {
    const mutate = vi.fn();
    let settleLatest = async (_outcome: {
      error?: Error;
      saved?: unknown;
    }) => {};

    const useMutation = (hook: Callbacks = {}) => {
      const [variables, setVariables] = useState<unknown>(undefined);
      const [isPending, setIsPending] = useState(false);
      const isMounted = useRef(true);
      useEffect(() => {
        isMounted.current = true;
        return () => {
          isMounted.current = false;
        };
      }, []);

      return {
        isPending,
        variables,
        mutate: (input: unknown, call: Callbacks = {}) => {
          mutate(input, call);
          setVariables(input);
          setIsPending(true);
          settleLatest = async ({ error, saved }) => {
            if (error) {
              await hook.onError?.(error);
              await hook.onSettled?.(undefined, error);
              if (isMounted.current) {
                await call.onError?.(error);
              }
            } else {
              await hook.onSuccess?.(saved, input);
              await hook.onSettled?.(saved, null);
              if (isMounted.current) {
                await call.onSuccess?.(saved, input);
              }
            }
            if (isMounted.current) {
              await call.onSettled?.(saved, error ?? null);
            }
            setIsPending(false);
          };
        },
      };
    };

    return {
      mutate,
      useMutation,
      succeed: (saved: unknown) => settleLatest({ saved }),
      fail: (error: Error = new Error('save failed')) =>
        settleLatest({ error }),
    };
  };

  return {
    query,
    updateInstance: pendingMutation(),
    createPhase: pendingMutation(),
    utils,
    toast,
    logger,
    listeners,
    useSyncExternalStore,
  };
});

type FormRequest = { phaseId: string };
type FormQueries = {
  decision: { getPhaseFormSchemas: (input: FormRequest) => FormRequest };
};

const validForm = {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string', title: 'Title', 'x-format': 'short-text' },
    summary: { type: 'string', title: 'Summary', 'x-format': 'long-text' },
  },
};

const refresh = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const prefetch = vi.hoisted(() => vi.fn());

vi.mock('next/dynamic', () => import('@/testing/nextDynamic'));
const createProposal = vi.hoisted(() => vi.fn());
// A test that sets `isReal` gets the real provider and link instead.
const translation = vi.hoisted(() => ({
  current: null as object | null,
  isReal: false,
  response: null as object | null,
}));
vi.mock('../DecisionTranslationContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../DecisionTranslationContext')>();
  return {
    ...actual,
    useDecisionTranslation: () =>
      translation.isReal
        ? actual.useDecisionTranslation()
        : translation.current,
  };
});
vi.mock('../DecisionTranslateLink', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../DecisionTranslateLink')>();
  const { createElement } = await import('react');
  return {
    DecisionTranslateLink: (
      props: ComponentProps<typeof actual.DecisionTranslateLink>,
    ) =>
      translation.isReal
        ? createElement(actual.DecisionTranslateLink, props)
        : createElement('span', null, 'Translate link'),
  };
});
vi.mock('../useCreateProposal', () => ({
  useCreateProposal: () => ({
    createProposal,
    isCreating: false,
    isReady: true,
  }),
}));
beforeAll(dynamicImportsSettled);

vi.mock('@op/api/client', () => ({
  isTRPCClientError: (error: unknown) =>
    error instanceof Error && 'data' in error,
  trpc: {
    useUtils: () => ({
      decision: {
        getDecisionBySlug: utils,
        listDecisionProfiles: { invalidate: utils.invalidateList },
      },
    }),
    useSuspenseQueries: (build: (t: FormQueries) => FormRequest[]) => {
      if (query.formsError) {
        throw query.formsError;
      }
      const requests = build({
        decision: { getPhaseFormSchemas: (input) => input },
      });
      query.formRequests.push(...requests);
      return [
        requests.map(({ phaseId }) => {
          const schema = query.forms[phaseId];
          return { formSchemas: schema ? [{ schema }] : [] };
        }),
      ];
    },
    account: {
      getUserProfiles: {
        useSuspenseQuery: () => [{ items: query.userProfiles }],
      },
    },
    decision: {
      getDecisionBySlug: {
        useSuspenseQuery: ({ slug }: { slug: string }) => {
          if (query.error) {
            throw query.error;
          }
          const decisionProfile = useSyncExternalStore(
            (listener) => {
              listeners.add(listener);
              return () => listeners.delete(listener);
            },
            () =>
              slug === 'decision-community-fund' && query.liveProfile
                ? query.liveProfile
                : query.decisionProfile,
          );
          return [decisionProfile];
        },
      },
      updateDecisionInstance: { useMutation: updateInstance.useMutation },
      createPhase: { useMutation: createPhase.useMutation },
      reorderPhases: { useMutation: () => ({ mutate: () => {} }) },
    },
    resources: {
      list: {
        useSuspenseQuery: () => [{ items: query.resources }],
      },
    },
    translation: {
      translateDecision: {
        useMutation: () => ({
          mutateAsync: async () => translation.response,
        }),
      },
      translateResources: {
        useMutation: () => ({
          mutateAsync: async () => ({ translations: {} }),
        }),
      },
    },
  },
}));

// The i18n Link prefetches through the app router and an IntersectionObserver,
// neither of which a unit test has.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({ prefetch, push: () => {}, refresh, replace }),
  usePathname: () => '/',
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

vi.mock('@/hooks/useCanLinkToProfile', () => ({
  useCanLinkToProfile: () => false,
}));
vi.mock('@op/logging/client', () => ({ logger }));
vi.mock('./ProcessAdminsDialog', () => ({
  ProcessAdminsDialog: ({ profileId }: { profileId: string }) => (
    <button type="button" data-profile-id={profileId}>
      Manage admins
    </button>
  ),
}));
vi.mock('@/components/SidebarNav', () => ({
  SidebarNav: ({ borderless }: { borderless?: boolean }) => (
    <nav data-testid="sidebar-nav" data-borderless={borderless} />
  ),
}));
vi.mock('@/components/LocaleChooser', () => ({
  LocaleChooser: () => <div data-testid="locale-chooser" />,
  VisitorLocaleChooser: () => <div data-testid="visitor-locale-chooser" />,
}));
vi.mock('@/components/SiteHeader/UserAvatarMenu', () => ({
  UserAvatarMenu: () => <div data-testid="account-menu" />,
}));
vi.mock('./ProcessAdminsPanel', () => ({
  ProcessAdminsPanel: ({ profileId }: { profileId: string }) => (
    <div data-testid="admins-panel" data-profile-id={profileId} />
  ),
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => posthog }));

vi.mock('@/components/Resources/PinnedResourceCard', () => ({
  PinnedResourceCard: ({ resource }: { resource: { title: string } }) => (
    <div data-testid="pinned-resource">{resource.title}</div>
  ),
}));

// The upload modal owns its own mutations; this test only needs its change signal.
vi.mock('../BannerUploadModal', () => ({
  BannerUploadModal: ({
    isOpen,
    onChange,
  }: {
    isOpen: boolean;
    onChange?: () => void;
  }) =>
    isOpen ? (
      <button type="button" onClick={onChange}>
        Save banner
      </button>
    ) : null,
}));

// TipTap needs a real DOM selection; a textarea seeded from `content` that
// emits a one-paragraph doc is enough to drive open, type and commit.
const paragraphDoc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
vi.mock('@tiptap/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  generateJSON: (html: string) => paragraphDoc(html),
}));
vi.mock('@op/sense/RichTextEditor', () => ({
  RichTextEditor: ({
    content,
    placeholder,
    ariaLabelledBy,
    onChangeJSON,
  }: {
    content?: string | object;
    placeholder?: string;
    ariaLabelledBy?: string;
    onChangeJSON?: (json: object) => void;
  }) => (
    <textarea
      aria-labelledby={ariaLabelledBy}
      placeholder={placeholder}
      defaultValue={
        typeof content === 'string' ? content : JSON.stringify(content)
      }
      onChange={(event) => onChangeJSON?.(paragraphDoc(event.target.value))}
    />
  ),
  RichTextViewer: ({
    content,
    extensions,
  }: {
    content: object;
    extensions?: unknown[];
  }) => (
    <div data-testid="about-viewer" data-extensions={String(extensions)}>
      {JSON.stringify(content)}
    </div>
  ),
}));
vi.mock('@/components/RichTextEditor', () => ({
  RichTextEditorField: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  RichTextEditorToolbar: () => (
    <div role="toolbar" aria-label="Formatting">
      <button type="button">Bold</button>
    </div>
  ),
}));
vi.mock('@/components/RichTextEditor/editorConfig', () => ({
  getProposalExtensions: () => [],
  getViewerExtensions: () => ['viewer-extensions'],
}));
const member = { currentProfile: { id: 'viewer-profile' }, isAnonymous: false };
const viewer = vi.hoisted(() => {
  const state: { user: unknown } = { user: null };
  return state;
});
vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({ user: viewer.user }),
}));
const openPanel = vi.hoisted(() => vi.fn());
vi.mock('nuqs', () => ({ useQueryState: () => [null, vi.fn()] }));
vi.mock('../panelState', () => ({
  useDecisionPanelState: () => ({
    panel: null,
    isAddingResource: false,
    openPanel,
  }),
}));
vi.mock('@/hooks/useClaimAccount', () => ({
  getClaimEmailErrorMessage: () => '',
  getClaimPhoneErrorMessage: () => '',
  getOnboardingPath: () => '/',
  goToOnboarding: () => {},
  useClaimAccount: () => ({}),
}));
vi.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => false }));
vi.mock('@op/supabase/client', () => ({ createSBBrowserClient: () => ({}) }));
vi.mock('../DecisionUpdatesToggle', () => ({
  DecisionUpdatesToggle: () => (
    <button type="button">Toggle updates panel</button>
  ),
}));

const SLUG = 'community-fund';

const profile = ({
  status = ProcessStatus.PUBLISHED,
  description = null,
  phases = [],
  currentStateId = null,
  steward = null,
  owner = null,
  heroImage,
  body,
  isPrivate = false,
  targets = {},
  name = 'Community Fund',
  proposalTemplate,
  profileId = 'profile-1',
  access = { admin: true, read: true },
  subhead,
  developPlaceholder,
  templateId,
}: {
  access?: Partial<DecisionAccess>;
  name?: string;
  proposalTemplate?: object;
  profileId?: string | null;
  subhead?: string;
  developPlaceholder?: { beforePhaseId: string };
  templateId?: string;
  status?: string;
  description?: string | null;
  phases?: object[];
  currentStateId?: string | null;
  steward?: object | null;
  owner?: object | null;
  heroImage?: string;
  body?: string | object;
  isPrivate?: boolean;
  targets?: { expectedParticipants?: number; expectedProposals?: number };
}) => ({
  name,
  processInstance: {
    id: 'instance-1',
    profileId,
    status,
    description,
    currentStateId,
    steward,
    owner,
    phases,
    access,
    instanceData: {
      phases,
      developPlaceholder,
      templateId,
      config: { isPrivate, ...targets },
      proposalTemplate,
      overview:
        heroImage || body || subhead
          ? { heroImage, body, description: subhead }
          : undefined,
    },
  },
});

const seed = ({
  forms = {},
  ...options
}: Parameters<typeof profile>[0] & { forms?: Record<string, object> }) => {
  query.decisionProfile = profile(options);
  query.forms = forms;
};

const overview = (isOpen = false, aboutSlot: ReactNode = null) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <ProcessAdminOverview slug={SLUG} isOpen={isOpen} aboutSlot={aboutSlot} />
  </NextIntlClientProvider>
);

const renderOverview = (isOpen = false, aboutSlot: ReactNode = null) =>
  render(overview(isOpen, aboutSlot));

const succeedSave = (saved: unknown) =>
  act(() => updateInstance.succeed(saved));
const failSave = () => act(() => updateInstance.fail());
const launchSave = async ({
  isPrivate = false,
  targets = {},
}: {
  isPrivate?: boolean;
  targets?: { expectedParticipants?: number; expectedProposals?: number };
} = {}) => {
  await succeedSave({
    slug: 'decision-community-fund',
    processInstance: {
      status: ProcessStatus.PUBLISHED,
      instanceData: { config: { isPrivate, ...targets } },
    },
    didPublish: true,
  });
  // The launching form holds for a moment before the success step takes its place.
  await screen.findByRole(
    'dialog',
    { name: 'Your process is live' },
    { timeout: 2000 },
  );
};

const draftWithDescription = {
  status: ProcessStatus.DRAFT,
  description: 'A fund for neighbourhood projects',
};

const phase = {
  id: 'row-submit',
  slug: 'a1b2c3d4',
  phaseId: 'submit',
  name: 'Submit',
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2026-01-31T00:00:00.000Z',
};
const votePhase = {
  id: 'row-vote',
  slug: 'e5f6a7b8',
  phaseId: 'vote',
  name: 'Vote',
  startDate: '2026-02-01T00:00:00.000Z',
  endDate: '2026-02-28T00:00:00.000Z',
};
const developPhase = {
  id: 'row-develop',
  slug: 'c9d0e1f2',
  phaseId: 'develop',
  name: 'Develop',
  startDate: '2026-02-01T00:00:00.000Z',
  endDate: '2026-02-28T00:00:00.000Z',
  rules: { proposals: { develop: true } },
};
const ballotPhase = { ...votePhase, rules: { voting: { submit: true } } };
const resultsPhase = {
  ...votePhase,
  id: 'row-results',
  slug: 'f3a4b5c6',
  phaseId: 'results',
  name: 'Results',
  rules: {},
};
const scrollArea = () => {
  const area = screen.getByRole('main').parentElement;
  if (!area) {
    throw new Error('The page has no scroll area');
  }
  return area;
};
const launchButton = () =>
  screen.getByRole('button', { name: 'Launch process' });
const openLaunchDialog = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(launchButton());
  return screen.getByRole('dialog', { name: 'Launch process' });
};
const isChecked = (dialog: HTMLElement, name: RegExp) =>
  within(dialog).getByRole('radio', { name }).getAttribute('aria-checked') ===
  'true';
const hintOf = (button: HTMLElement) =>
  document.getElementById(button.getAttribute('aria-describedby') ?? '')
    ?.textContent;
const editorHref = (phaseSlug: string) =>
  `/en/decisions/${SLUG}/phase/${phaseSlug}`;

beforeEach(() => {
  viewer.user = member;
});

afterEach(() => {
  cleanup();
  query.decisionProfile = null;
  query.liveProfile = null;
  listeners.clear();
  query.resources = [];
  query.userProfiles = [];
  query.error = null;
  query.forms = {};
  query.formsError = null;
  query.formRequests = [];
  translation.current = null;
  vi.clearAllMocks();
});

describe('ProcessAdminOverview', () => {
  it('offers Add a phase in place of a phases empty state, beside the other empty states', () => {
    seed({});
    renderOverview();

    expect(screen.getByRole('button', { name: 'Add a phase' })).toBeTruthy();
    expect(screen.queryByText('No phases yet')).toBeNull();
    expect(screen.getByText('No pinned resources')).toBeTruthy();
    expect(screen.getByText('No description yet')).toBeTruthy();
  });

  it('lists the pinned resources in place of their empty state', () => {
    seed({});
    query.resources = [
      { id: 'resource-1', collectionId: 'collection-1', title: 'Budget guide' },
    ];
    renderOverview();

    expect(screen.getByTestId('pinned-resource').textContent).toBe(
      'Budget guide',
    );
    expect(
      screen.getByRole('heading', { name: 'Pinned Resources' }),
    ).toBeTruthy();
    expect(screen.queryByText('No pinned resources')).toBeNull();
  });

  it('opens the side panel on the add resource form from the empty state', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a resource' }));

    expect(openPanel).toHaveBeenCalledWith('resources', { addResource: true });
  });

  it('offers Add a resource after the pinned resources', () => {
    seed({});
    query.resources = [
      { id: 'resource-1', collectionId: 'collection-1', title: 'Budget guide' },
    ];
    renderOverview();

    const resource = screen.getByTestId('pinned-resource');
    const add = screen.getByRole('button', { name: 'Add a resource' });
    expect(
      resource.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('hides Add a resource from non-admins', () => {
    seed({ access: { admin: false, read: true } });
    query.resources = [
      { id: 'resource-1', collectionId: 'collection-1', title: 'Budget guide' },
    ];
    renderOverview(true);

    expect(screen.getByTestId('pinned-resource')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a resource' })).toBeNull();
  });

  it('keeps the app menu and home, and no process actions, when the process fails to load', () => {
    query.error = new Error('load failed');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderOverview();

    expect(screen.getByText("Couldn't load the overview")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Save and exit' })).toBeNull();
    expect(screen.queryByText('Draft process')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Launch process' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage admins' })).toBeNull();
  });

  it('renders the server-rendered About body over the plain description', () => {
    seed({ description: 'Plain description' });
    renderOverview(false, <p>Rich body</p>);

    expect(screen.getByText('Rich body')).toBeTruthy();
    expect(screen.queryByText('Plain description')).toBeNull();
  });

  it('falls back to the decoded plain description when there is no body', () => {
    seed({ description: 'Funds &amp; grants for the neighbourhood' });
    renderOverview();

    expect(
      screen.getByText('Funds & grants for the neighbourhood'),
    ).toBeTruthy();
    expect(screen.queryByText('No description yet')).toBeNull();
  });

  it('renders the phase timeline when the process has phases', () => {
    seed({ phases: [phase, votePhase], currentStateId: 'vote' });
    renderOverview(true);

    expect(screen.getByText('Submit')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Vote/ }).getAttribute('href'),
    ).toBe(`/decisions/${SLUG}/current`);
  });

  it('updates the rail when a refetch renames a phase or advances the current one', () => {
    seed({ phases: [phase, votePhase], currentStateId: 'submit' });
    const { rerender } = renderOverview(true);

    seed({
      phases: [{ ...phase, name: 'Ideas' }, votePhase],
      currentStateId: 'vote',
    });
    rerender(overview(true));

    expect(screen.getByText('Ideas')).toBeTruthy();
    expect(screen.queryByText('Submit')).toBeNull();
    expect(screen.getByRole('link', { name: /Vote/ })).toBeTruthy();
  });

  it('offers an admin of a live process Advance on the next phase', () => {
    seed({
      phases: [phase, votePhase],
      currentStateId: 'submit',
      access: { admin: true, read: true },
    });
    renderOverview(true);

    expect(screen.getByRole('button', { name: 'Advance' })).toBeTruthy();
  });

  it('offers Advance to admins only', () => {
    seed({
      phases: [phase, votePhase],
      currentStateId: 'submit',
      access: { admin: false, read: true },
    });
    renderOverview(true);

    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();
  });

  it.each([
    ProcessStatus.DRAFT,
    ProcessStatus.COMPLETED,
    ProcessStatus.CANCELLED,
  ])('offers no Advance on a %s process', (status) => {
    seed({
      status,
      phases: [phase, votePhase],
      currentStateId: 'submit',
      access: { admin: true, read: true },
    });
    renderOverview();

    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();
  });

  it('hides Advance while the rail of a live process is editing', async () => {
    seed({
      phases: [phase, votePhase],
      currentStateId: 'submit',
      access: { admin: true, read: true },
    });
    renderOverview(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));
    expect(screen.queryByRole('button', { name: 'Advance' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Advance' })).toBeTruthy();
  });

  it('shows the phases of a draft as editable cards', () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase, votePhase] });
    renderOverview();

    expect(
      screen.getByRole('link', { name: /Submit/ }).getAttribute('href'),
    ).toBe(editorHref('a1b2c3d4'));
    expect(
      screen.getByRole('link', { name: /Vote/ }).getAttribute('href'),
    ).toBe(editorHref('e5f6a7b8'));
  });

  it('asks a live process to set up an upcoming phase that has no form yet', () => {
    seed({
      phases: [phase, developPhase],
      currentStateId: 'submit',
    });
    renderOverview(true);

    expect(
      screen.getByRole('link', { name: 'Set up Develop' }).getAttribute('href'),
    ).toBe(editorHref('c9d0e1f2'));
  });

  it('does not ask a live process to set up a phase that is ready', () => {
    seed({
      phases: [phase, developPhase],
      currentStateId: 'submit',
      forms: { develop: validForm },
    });
    renderOverview(true);

    expect(screen.getByText('Develop')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Set up/ })).toBeNull();
  });

  it('keeps the rail of a live process at rest', () => {
    seed({ phases: [phase, votePhase], currentStateId: 'vote' });
    renderOverview(true);

    expect(screen.queryByRole('link', { name: /Submit/ })).toBeNull();
  });

  it('switches a live process rail into editing and back', async () => {
    seed({ phases: [phase, votePhase], currentStateId: 'vote' });
    renderOverview(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));
    expect(
      screen.getByRole('link', { name: /Submit/ }).getAttribute('href'),
    ).toBe(editorHref('a1b2c3d4'));

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('link', { name: /Submit/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit phases' })).toBeTruthy();
  });

  it('gives a live process with no phases no Edit button', () => {
    seed({ phases: [] });
    renderOverview(true);

    expect(screen.queryByRole('button', { name: 'Edit phases' })).toBeNull();
  });

  it('offers Add a phase under a draft rail, and behind Edit on a live one', async () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    const { unmount } = renderOverview();
    expect(screen.getByRole('button', { name: 'Add a phase' })).toBeTruthy();
    unmount();

    seed({ phases: [phase, ballotPhase], currentStateId: 'submit' });
    renderOverview(true);
    const user = userEvent.setup();
    expect(screen.queryByRole('button', { name: 'Add a phase' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));
    expect(screen.getByRole('button', { name: 'Add a phase' })).toBeTruthy();
  });

  it('appends the picked kind at the end with its capabilities', async () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase, ballotPhase] });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Review' }));

    expect(createPhase.mutate).toHaveBeenCalledWith(
      {
        instanceId: 'instance-1',
        name: 'Review',
        sortOrder: 2,
        data: {
          rules: {
            proposals: { submit: false },
            reviews: { submit: true },
            voting: { submit: false },
            advancement: { method: 'manual' },
          },
        },
      },
      { onSuccess: expect.any(Function) },
    );

    await act(() => createPhase.succeed({ id: 'row-new' }));
    expect(toast.success).toHaveBeenCalledWith('Phase added.');
    expect(utils.invalidate).toHaveBeenCalledWith({ slug: SLUG }, undefined, {
      cancelRefetch: false,
    });
  });

  it('names a new phase after its menu item and washes its card once', async () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase, ballotPhase] });
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Review' }));
    expect(createPhase.mutate.mock.calls[0]?.[0]).toMatchObject({
      name: 'Review',
    });

    await act(() => createPhase.succeed({ id: 'row-new' }));
    seed({
      status: ProcessStatus.DRAFT,
      phases: [
        phase,
        ballotPhase,
        {
          ...votePhase,
          id: 'row-new',
          slug: 'b7c8d9e0',
          phaseId: 'review',
          name: 'Review',
          rules: { reviews: { submit: true } },
        },
      ],
    });
    rerender(overview());

    const wash = await waitFor(() => {
      const element = document.querySelector('.animate-highlight-fade');
      expect(element).not.toBeNull();
      return element!;
    });
    expect(wash.textContent).toContain('Review');
    expect(wash.textContent).not.toContain('Submit');

    fireEvent.animationEnd(wash);
    expect(document.querySelector('.animate-highlight-fade')).toBeNull();
    expect(wash.isConnected).toBe(true);
  });

  it('adds the develop placeholder in front of results once the process collects', async () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [
        { ...phase, rules: { proposals: { submit: true } } },
        resultsPhase,
      ],
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(
      await screen.findByRole('menuitem', { name: /Development/ }),
    );

    expect(createPhase.mutate).not.toHaveBeenCalled();
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      developPlaceholder: { beforePhaseId: 'results' },
    });
  });

  it('hides the kinds a process can have only once, and holds Develop until something collects', async () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [resultsPhase],
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));

    const develop = await screen.findByRole('menuitem', {
      name: /Development/,
    });
    expect(screen.queryByRole('menuitem', { name: /Results/ })).toBeNull();
    expect(
      screen
        .getByRole('menuitem', { name: 'Submissions' })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
    expect(develop.getAttribute('aria-disabled')).toBe('true');
    expect(develop.textContent).toContain('Add a Submissions phase first');

    await user.click(develop);
    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('keeps Add a phase and its focus after the first add on a live process', async () => {
    seed({});
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    screen.getByRole('button', { name: 'Add a phase' }).focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('menuitem', { name: 'Review' }));
    const trigger = screen.getByRole('button', { name: 'Add a phase' });
    trigger.focus();

    await act(() => createPhase.succeed({ id: 'row-new' }));
    seed({ phases: [{ ...phase, rules: { proposals: { submit: true } } }] });
    rerender(overview());

    expect(screen.getByRole('button', { name: 'Add a phase' })).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('keeps Add a phase busy across Done and Edit while an add is in flight', async () => {
    seed({ phases: [ballotPhase], currentStateId: 'vote' });
    renderOverview(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));
    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Review' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.click(screen.getByRole('button', { name: 'Edit phases' }));

    const trigger = screen.getByRole('button', { name: 'Add a phase' });
    expect(trigger.getAttribute('aria-busy')).toBe('true');
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(trigger.hasAttribute('disabled')).toBe(false);
    await user.click(trigger);
    trigger.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(screen.queryByRole('menuitem')).toBeNull();
    expect(createPhase.mutate).toHaveBeenCalledTimes(1);
  });

  it('adds a phase before the results phase, which stays last', async () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [
        { ...phase, rules: { proposals: { submit: true } } },
        resultsPhase,
      ],
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Voting' }));

    expect(createPhase.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ sortOrder: 1 }),
      { onSuccess: expect.any(Function) },
    );
  });

  it('adds a Collect phase first on a draft', async () => {
    seed({ status: ProcessStatus.DRAFT, phases: [ballotPhase, resultsPhase] });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Submissions' }),
    );

    expect(createPhase.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Submissions', sortOrder: 0 }),
      { onSuccess: expect.any(Function) },
    );
  });

  it('adds a Collect phase after the current phase of a live process', async () => {
    seed({ phases: [ballotPhase], currentStateId: 'vote' });
    renderOverview(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));
    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Submissions' }),
    );

    expect(createPhase.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Submissions', sortOrder: 1 }),
      { onSuccess: expect.any(Function) },
    );
  });

  it.each([ProcessStatus.COMPLETED, ProcessStatus.CANCELLED])(
    'offers no add on a %s process',
    async (status) => {
      seed({ status, phases: [phase, ballotPhase], currentStateId: 'submit' });
      const { unmount } = renderOverview(true);
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Edit phases' }));
      expect(screen.queryByRole('button', { name: 'Add a phase' })).toBeNull();
      unmount();

      seed({ status });
      renderOverview();
      expect(screen.queryByRole('button', { name: 'Add a phase' })).toBeNull();
    },
  );

  it('offers no add on a live process whose results phase is running', async () => {
    seed({
      phases: [phase, resultsPhase],
      currentStateId: 'results',
    });
    renderOverview(true);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit phases' }));

    expect(screen.queryByRole('button', { name: 'Add a phase' })).toBeNull();
  });

  it('toasts and logs when adding a phase fails', async () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Review' }));
    await act(() => createPhase.fail());

    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(logger.error).toHaveBeenCalledWith('Phase create failed', {
      error: expect.any(Error),
    });
  });

  it('gives a draft no Edit button, as its rail is always editing', () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    renderOverview();

    expect(screen.queryByRole('button', { name: 'Edit phases' })).toBeNull();
  });

  it('links to the proposals once the process is open', () => {
    seed({ phases: [phase] });
    renderOverview(true);

    expect(
      screen.getByRole('link', { name: 'View proposals' }).getAttribute('href'),
    ).toContain(`/decisions/${SLUG}/current`);
  });

  it('keeps the timeline and the proposals link closed until the process is open', () => {
    seed({ phases: [phase] });
    renderOverview(false);

    expect(screen.queryByRole('link', { name: 'View proposals' })).toBeNull();
    expect(screen.getByText('Submit')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Submit/ })).toBeNull();
  });

  it.each([
    [
      'publishes the draft',
      { status: ProcessStatus.PUBLISHED, phases: [phase] },
    ],
    [
      'moves the first start date',
      {
        status: ProcessStatus.DRAFT,
        phases: [{ ...phase, startDate: '2026-02-01T00:00:00.000Z' }],
      },
    ],
    ['removes the last phase', { status: ProcessStatus.DRAFT, phases: [] }],
  ])('refreshes the page when a refetch %s', (_change, refetched) => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    const { rerender } = renderOverview();
    expect(refresh).not.toHaveBeenCalled();

    seed(refetched);
    rerender(overview());

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh the page when a refetch leaves the status and dates alone', async () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('Neighbourhood Fund{Enter}');
    await succeedSave(
      profile({
        status: ProcessStatus.DRAFT,
        phases: [phase],
        name: 'Neighbourhood Fund',
      }),
    );

    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows the steward with the name isolated', () => {
    seed({ steward: { name: 'Amal Haddad', slug: 'amal' } });
    renderOverview();

    const name = screen.getByText('Amal Haddad', { selector: 'bdi' });
    expect(name.closest('span')?.textContent).toBe('Stewarded by Amal Haddad');
  });

  it('keeps the steward after a draft rename saves', async () => {
    seed({
      status: ProcessStatus.DRAFT,
      steward: { name: 'Amal Haddad', slug: 'amal' },
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('Neighbourhood Fund{Enter}');
    const { steward: _steward, ...savedInstance } = profile({
      status: ProcessStatus.DRAFT,
      name: 'Neighbourhood Fund',
    }).processInstance;
    await succeedSave({
      name: 'Neighbourhood Fund',
      processInstance: savedInstance,
    });

    expect(screen.getByText('Amal Haddad', { selector: 'bdi' })).toBeTruthy();
  });

  it('marks a draft and lets its admin save and exit to the decisions list', () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();

    expect(screen.getByText('Draft process')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Save and exit' }).getAttribute('href'),
    ).toMatch(/\/decisions$/);
    expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Toggle sidebar' })).toBeNull();
    expect(screen.queryByTestId('sidebar-nav')).toBeNull();
  });

  it.each([
    ProcessStatus.PUBLISHED,
    ProcessStatus.COMPLETED,
    ProcessStatus.CANCELLED,
  ])('gives a %s process the app bar and menu, not the draft bar', (status) => {
    seed({ status });
    renderOverview();

    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
    expect(
      screen.getByTestId('sidebar-nav').hasAttribute('data-borderless'),
    ).toBe(false);
    expect(screen.getByTestId('visitor-locale-chooser')).toBeTruthy();
    expect(screen.queryByTestId('locale-chooser')).toBeNull();
    expect(screen.getByTestId('account-menu')).toBeTruthy();
    expect(screen.queryByText('Draft process')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Save and exit' })).toBeNull();
  });

  it('gives a draft its admins and a launch, not Settings', () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();

    expect(screen.getByRole('button', { name: 'Manage admins' })).toBeTruthy();
    expect(launchButton()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  });

  it('holds the launch of a draft with no phases and says to add one', () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();

    const launch = launchButton();
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(hintOf(launch)).toBe('Add a phase before launching.');
  });

  it('holds the launch until the first phase is set up, whatever the later phases', () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, endDate: null }, votePhase],
    });
    renderOverview();

    const launch = launchButton();
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(hintOf(launch)).toBe(
      'Finish setting up the first phase before launching.',
    );
  });

  it.each([
    ['no description', { description: null }],
    ['a blank description', { description: '  ' }],
    ['an encoded blank description', { description: '&nbsp;' }],
    ['a cleared About', { description: null, body: paragraphDoc('') }],
  ])(
    'holds the launch of a ready draft with %s and says to add one',
    (_case, about) => {
      seed({ status: ProcessStatus.DRAFT, phases: [phase], ...about });
      renderOverview();

      const launch = launchButton();
      expect(launch.getAttribute('aria-disabled')).toBe('true');
      expect(hintOf(launch)).toBe(
        '“About the process” is required for launch.',
      );
    },
  );

  it.each([
    [
      'an About body and no plain description',
      { description: null, body: paragraphDoc('Grants') },
    ],
    [
      'a cleared About over a plain description',
      { description: 'Grants', body: paragraphDoc('') },
    ],
  ])('launches a ready draft with %s', (_case, about) => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase], ...about });
    renderOverview();

    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('names the unready first phase before the missing description', () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, endDate: null }],
      description: null,
    });
    renderOverview();

    expect(hintOf(launchButton())).toBe(
      'Finish setting up the first phase before launching.',
    );
  });

  const titleOnly = {
    ...validForm,
    properties: { title: validForm.properties.title },
  };
  const { required: _required, ...titleOptional } = validForm;
  const unlabelled = {
    ...validForm,
    properties: {
      ...validForm.properties,
      summary: { type: 'string', title: ' ', 'x-format': 'long-text' },
    },
  };

  it.each([
    ['no form', { submit: true }, undefined],
    ['an optional title', { submit: true }, titleOptional],
    ['a field with no label', { submit: true }, unlabelled],
    ['a develop phase with no form', { develop: true }, undefined],
  ])(
    'holds the launch while the first phase collects proposals under %s',
    (_case, proposals, form) => {
      seed({
        status: ProcessStatus.DRAFT,
        phases: [{ ...phase, rules: { proposals } }],
        forms: form ? { submit: form } : {},
      });
      renderOverview();

      const launch = launchButton();
      expect(launch.getAttribute('aria-disabled')).toBe('true');
      expect(hintOf(launch)).toBe(
        'Finish setting up the first phase before launching.',
      );
    },
  );

  it('launches when the first phase collects proposals under only a title', () => {
    seed({
      ...draftWithDescription,
      phases: [{ ...phase, rules: { proposals: { submit: true } } }],
      forms: { submit: titleOnly },
    });
    renderOverview();

    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('asks the server for the form of the first phase in this decision', () => {
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, rules: { proposals: { submit: true } } }],
      forms: { submit: validForm },
    });
    renderOverview();

    expect(query.formRequests).toContainEqual({
      processInstanceId: 'instance-1',
      phaseId: 'submit',
      type: 'proposal',
    });
  });

  it('launches on a valid first form whatever the form of a later collecting phase', () => {
    seed({
      ...draftWithDescription,
      phases: [
        { ...phase, rules: { proposals: { submit: true } } },
        developPhase,
      ],
      forms: { submit: validForm },
    });
    renderOverview();

    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('holds the launch and says why when the form check fails, and keeps the overview', () => {
    query.formsError = new Error('form check failed');
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, rules: { proposals: { submit: true } } }],
    });
    renderOverview();

    const launch = launchButton();
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(hintOf(launch)).toBe(
      "We couldn't check whether the first phase is ready. Refresh the page to try again.",
    );
    expect(screen.getAllByText('Community Fund').length).toBeGreaterThan(0);
  });

  it("enables the launch once the first phase's form is valid", () => {
    seed({
      ...draftWithDescription,
      phases: [{ ...phase, rules: { proposals: { submit: true } } }],
      forms: { submit: validForm },
    });
    renderOverview();

    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('ignores a click, Enter and Space on a held launch', async () => {
    const user = userEvent.setup();
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, endDate: null }],
    });
    renderOverview();

    const launch = launchButton();
    await user.click(launch);
    act(() => launch.focus());
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(document.activeElement).toBe(launch);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('enables the launch once the first phase is set up, even with a later phase unready', () => {
    seed({
      ...draftWithDescription,
      phases: [phase, { ...votePhase, startDate: null }],
    });
    renderOverview();

    const launch = launchButton();
    expect(launch.getAttribute('aria-disabled')).toBe('false');
    expect(launch.hasAttribute('aria-describedby')).toBe(false);
  });

  it('enables the launch in place when a refetch makes the first phase ready', () => {
    seed({
      ...draftWithDescription,
      phases: [{ ...phase, startDate: null }],
    });
    const { rerender } = renderOverview();
    expect(launchButton().getAttribute('aria-disabled')).toBe('true');
    act(() => launchButton().focus());

    seed({ ...draftWithDescription, phases: [phase] });
    rerender(overview());

    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
    expect(document.activeElement).toBe(launchButton());
  });

  it('opens the admins of the process it shows', () => {
    seed({ status: ProcessStatus.DRAFT, profileId: 'profile-7' });
    renderOverview();

    expect(
      screen
        .getByRole('button', { name: 'Manage admins' })
        .getAttribute('data-profile-id'),
    ).toBe('profile-7');
  });

  it('keeps the launch but offers no admins when the process has no profile', () => {
    seed({ status: ProcessStatus.DRAFT, profileId: null });
    renderOverview();

    expect(screen.queryByRole('button', { name: 'Manage admins' })).toBeNull();
    expect(launchButton()).toBeTruthy();
  });

  it('launches a ready draft with the visibility chosen in the dialog, then shows it is live', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    expect(isChecked(dialog, /Listed/)).toBe(true);

    await user.click(within(dialog).getByRole('radio', { name: /Unlisted/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      status: ProcessStatus.PUBLISHED,
      config: {
        isPrivate: true,
        expectedParticipants: null,
        expectedProposals: null,
      },
    });
    await launchSave({ isPrivate: true });

    const live = screen.getByRole('dialog', { name: 'Your process is live' });
    expect(document.activeElement?.textContent).toBe('Your process is live');
    expect(
      within(live).getByText(
        "It's unlisted. Only people you share the link with can find it.",
      ),
    ).toBeTruthy();
    expect(within(live).queryByRole('button', { name: 'Close' })).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(utils.invalidate).not.toHaveBeenCalled();
    expect(utils.setData).not.toHaveBeenCalled();
    expect(utils.invalidateList).toHaveBeenCalledTimes(1);
    expect(posthog.capture).toHaveBeenCalledTimes(1);
    expect(posthog.capture).toHaveBeenCalledWith(
      'process_launch_confirmed',
      expect.objectContaining({
        process_id: 'instance-1',
        location: expect.any(String),
        timezone: expect.any(String),
        language: expect.any(String),
      }),
    );
  });

  it('says a public process is open to anyone with the link', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();

    expect(
      screen.getByText(
        "It's public. Anyone can find it in Common's processes.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Baseline saved/)).toBeNull();
  });

  it('holds the launching form, faded and locked, for a moment before showing the process is live', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await succeedSave({
      slug: 'decision-community-fund',
      processInstance: { status: ProcessStatus.PUBLISHED, instanceData: {} },
      didPublish: true,
    });

    const leaving = screen.getByRole('dialog', { name: 'Launch process' });
    expect(leaving.querySelector('[data-committing]')).toBeTruthy();
    expect(
      within(leaving)
        .getByRole('button', { name: 'Cancel' })
        .hasAttribute('disabled'),
    ).toBe(true);
    await user.keyboard('{Escape}');
    expect(replace).not.toHaveBeenCalled();
    expect(
      await screen.findByRole(
        'dialog',
        { name: 'Your process is live' },
        { timeout: 2000 },
      ),
    ).toBeTruthy();
  });

  it('shows the targets saved at launch as the baseline, and nothing without them', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    const { unmount } = renderOverview();

    let dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave({
      targets: { expectedParticipants: 250, expectedProposals: 1 },
    });
    expect(
      screen.getByText('Baseline saved: 250 participants, 1 submission'),
    ).toBeTruthy();
    unmount();

    renderOverview();
    dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave({ targets: { expectedProposals: 40 } });
    expect(screen.getByText('Baseline saved: 40 submissions')).toBeTruthy();
    unmount();
  });

  it('closes the dialog and goes to the live process at its new address', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    const goLive = screen.getByRole('button', {
      name: 'Go to your live process',
    });
    fireEvent.click(goLive);
    fireEvent.click(goLive);

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Your process is live' }),
      ).toBeNull(),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
    expect(prefetch).toHaveBeenCalledWith(
      '/en/decisions/decision-community-fund',
      expect.objectContaining({ kind: 'full' }),
    );
    await user.keyboard('{Escape}');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('opens the live process where the admin was scrolled to on the draft', async () => {
    const user = userEvent.setup();
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    window.history.replaceState(null, '', `/en/decisions/${SLUG}`);
    const { unmount } = renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    scrollArea().scrollTop = 640;
    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
    unmount();
    window.history.replaceState(
      null,
      '',
      '/en/decisions/decision-community-fund',
    );
    renderOverview();

    expect(scrollArea().scrollTop).toBe(640);
  });

  it('comes back where the admin left it on Back, and at the top by link', () => {
    seed({ status: ProcessStatus.DRAFT, phases: [phase] });
    const overviewPath = `/en/decisions/${SLUG}`;
    window.history.pushState(null, '', overviewPath);
    const first = renderOverview();
    scrollArea().scrollTop = 640;
    fireEvent.scroll(scrollArea());
    first.unmount();
    window.history.pushState(null, '', editorHref(phase.slug));

    window.history.pushState(null, '', overviewPath);
    const byLink = renderOverview();
    expect(scrollArea().scrollTop).toBe(0);
    scrollArea().scrollTop = 640;
    fireEvent.scroll(scrollArea());
    byLink.unmount();

    window.history.replaceState(null, '', overviewPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
    renderOverview();
    expect(scrollArea().scrollTop).toBe(640);
  });

  it('does not navigate later when the page goes away while the dialog is leaving', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    const { unmount } = renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(replace).not.toHaveBeenCalled();
  });

  it('turns the draft into the live process in place, then moves to its new address and says it is live', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    expect(utils.prefetch).toHaveBeenCalledWith({
      slug: 'decision-community-fund',
    });
    query.liveProfile = profile({
      status: ProcessStatus.PUBLISHED,
      phases: [phase],
    });
    const goLive = screen.getByRole('button', {
      name: 'Go to your live process',
    });
    fireEvent.click(goLive);
    fireEvent.click(goLive);

    const frame = () => document.querySelector('[data-slot="sidebar-wrapper"]');
    expect(frame()?.className).not.toContain('launch-playing');
    expect(frame()?.getAttribute('aria-busy')).toBe('true');
    expect(frame()?.hasAttribute('inert')).toBe(true);
    await waitFor(() => expect(frame()?.className).toContain('launch-playing'));
    expect(frame()?.hasAttribute('inert')).toBe(false);
    expect(
      document
        .querySelector('[data-launch="header-draft"]')
        ?.hasAttribute('inert'),
    ).toBe(true);
    expect(document.querySelector('[data-launch="header-live"]')).toBeTruthy();
    expect(document.querySelector('[data-launch="hero-cta"]')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Edit phases' }).dataset.launch,
    ).toBe('edit-a');
    expect(toast.success).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
    expect(frame()?.className).not.toContain('launch-playing');
    expect(document.querySelector('[data-launch="header-draft"]')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('main'));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('brings in when the process opens, in place of the actions, after a launch before its first phase starts', async () => {
    const user = userEvent.setup();
    const laterPhase = {
      ...phase,
      startDate: '2099-01-01T00:00:00.000Z',
      endDate: '2099-01-31T00:00:00.000Z',
    };
    seed({ ...draftWithDescription, phases: [laterPhase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    query.liveProfile = profile({
      status: ProcessStatus.PUBLISHED,
      phases: [laterPhase],
    });
    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );

    const frame = () => document.querySelector('[data-slot="sidebar-wrapper"]');
    await waitFor(() => expect(frame()?.className).toContain('launch-playing'));
    const heroCta = document.querySelector<HTMLElement>(
      '[data-launch="hero-cta-buttons"]',
    );
    expect(heroCta).toBeTruthy();
    expect(
      within(heroCta ?? document.body).getByText(/^Process starts /),
    ).toBeTruthy();
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
  }, 10_000);

  it('moves to the live address, saying it is live, when the live process does not load', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();
    utils.ensureData.mockRejectedValueOnce(new Error('offline'));

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('[data-slot="sidebar-wrapper"]')?.className,
    ).not.toContain('launch-playing');

    cleanup();
    seed({ status: ProcessStatus.PUBLISHED, phases: [phase] });
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ProcessAdminOverview
          slug="decision-community-fund"
          isOpen
          aboutSlot={null}
        />
      </NextIntlClientProvider>,
    );
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('moves to the live address, saying it is live, when the live process never loads', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();
    utils.ensureData.mockReturnValueOnce(new Promise(() => {}));

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    await user.click(
      screen.getByRole('button', { name: 'Go to your live process' }),
    );

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 4000,
    });
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(
      document.querySelector('[data-slot="sidebar-wrapper"]')?.className,
    ).not.toContain('launch-playing');
  }, 10_000);

  it('goes to the live process when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    await user.keyboard('{Escape}');

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
  });

  it('goes to the live process on a click outside the dialog', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    const backdrop = document.querySelector('[data-slot="dialog-overlay"]');
    if (!(backdrop instanceof HTMLElement)) {
      throw new Error('No dialog backdrop');
    }
    await user.click(backdrop);

    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1), {
      timeout: 2500,
    });
    expect(replace.mock.calls[0]?.[0]).toBe(
      '/en/decisions/decision-community-fund',
    );
  });

  it('copies the live process link without a locale, so each visitor gets their own language', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    const live = screen.getByRole('dialog', { name: 'Your process is live' });
    const liveUrl = `${window.location.origin}/decisions/decision-community-fund`;
    expect(
      within(live).getByRole<HTMLInputElement>('textbox', {
        name: 'Process link',
      }).value,
    ).toBe(liveUrl);

    await user.click(within(live).getByRole('button', { name: 'Copy' }));

    expect(await navigator.clipboard.readText()).toBe(liveUrl);
    expect(within(live).getByText('Copied')).toBeTruthy();
    expect(within(live).getByText('Link copied')).toBeTruthy();
    expect(within(live).getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('points to the link field when copying is blocked', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await launchSave();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
      new Error('blocked'),
    );
    await user.click(screen.getByRole('button', { name: 'Copy' }));

    expect(toast.error).toHaveBeenCalledWith(
      'Copying is blocked here — select the link instead.',
    );
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it.each([
    ['composed:pb', 'proposals'],
    ['composed:grant', 'applications'],
    ['composed:other', 'submissions'],
  ])(
    'names the expected count in a %s process after what it collects',
    async (templateId, entries) => {
      const user = userEvent.setup();
      seed({ ...draftWithDescription, phases: [phase], templateId });
      renderOverview();

      const dialog = await openLaunchDialog(user);

      expect(
        within(dialog).getByRole('textbox', {
          name: `Expected number of ${entries}`,
        }),
      ).toBeTruthy();
      expect(
        within(dialog).getByText(
          `All ${entries} received, whether or not they move forward`,
        ),
      ).toBeTruthy();
    },
  );

  it('launches with the targets entered in the dialog', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.type(
      within(dialog).getByRole('textbox', {
        name: 'Expected number of participants',
      }),
      '250',
    );
    await user.type(
      within(dialog).getByRole('textbox', {
        name: 'Expected number of submissions',
      }),
      '40',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      status: ProcessStatus.PUBLISHED,
      config: {
        isPrivate: false,
        expectedParticipants: 250,
        expectedProposals: 40,
      },
    });
  });

  it('opens with the saved targets and clears one the steward empties', async () => {
    const user = userEvent.setup();
    seed({
      ...draftWithDescription,
      phases: [phase],
      targets: { expectedParticipants: 250, expectedProposals: 40 },
    });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    const participants = within(dialog).getByRole<HTMLInputElement>('textbox', {
      name: 'Expected number of participants',
    });
    expect(participants.value).toBe('250');
    expect(
      within(dialog).getByRole<HTMLInputElement>('textbox', {
        name: 'Expected number of submissions',
      }).value,
    ).toBe('40');

    await user.clear(participants);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toStrictEqual({
      instanceId: 'instance-1',
      status: ProcessStatus.PUBLISHED,
      config: {
        isPrivate: false,
        expectedParticipants: null,
        expectedProposals: 40,
      },
    });
  });

  it.each([
    ['Expected number of participants', '-3', 'Must be at least 0'],
    ['Expected number of submissions', '1.5', 'Must be a whole number'],
  ])(
    'blocks the launch while %s holds %s and explains why once the field is left',
    async (name, typed, message) => {
      const user = userEvent.setup();
      seed({ ...draftWithDescription, phases: [phase] });
      renderOverview();

      const dialog = await openLaunchDialog(user);
      const field = within(dialog).getByRole('textbox', { name });
      const launch = within(dialog).getByRole('button', { name: 'Launch' });

      await user.type(field, typed);
      expect(launch.hasAttribute('disabled')).toBe(true);
      expect(within(dialog).queryByRole('alert')).toBeNull();

      await user.tab();
      const error = within(dialog).getByRole('alert');
      expect(error.textContent).toBe(message);
      expect(field.getAttribute('aria-describedby')).toContain(error.id);
      await user.click(launch);
      expect(updateInstance.mutate).not.toHaveBeenCalled();

      await user.clear(field);
      expect(within(dialog).queryByRole('alert')).toBeNull();
      expect(launch.hasAttribute('disabled')).toBe(false);
    },
  );

  it('accepts 0 as a target', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.type(
      within(dialog).getByRole('textbox', {
        name: 'Expected number of submissions',
      }),
      '0',
    );
    await user.tab();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toStrictEqual({
      instanceId: 'instance-1',
      status: ProcessStatus.PUBLISHED,
      config: {
        isPrivate: false,
        expectedParticipants: null,
        expectedProposals: 0,
      },
    });
  });

  it('empties a target holding only a minus sign when it loses focus', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    const participants = within(dialog).getByRole<HTMLInputElement>('textbox', {
      name: 'Expected number of participants',
    });
    await user.type(participants, '-');
    await user.tab();

    expect(participants.value).toBe('');
  });

  it('keeps the dialog and the chosen visibility when the launch fails', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('radio', { name: /Unlisted/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await failSave();

    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    const open = screen.getByRole('dialog', { name: 'Launch process' });
    expect(isChecked(open, /Unlisted/)).toBe(true);
    const confirm = within(open).getByRole('button', { name: 'Launch' });
    expect(confirm.hasAttribute('disabled')).toBe(false);
    expect(confirm.hasAttribute('aria-disabled')).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(confirm));
  });

  it('says the launch is still going when the save outlasts the hold', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));

    // The region is there before its text, so screen readers announce the text as a change.
    const statusTexts = () =>
      within(dialog)
        .getAllByRole('status')
        .map((status) => status.textContent);
    expect(statusTexts()).toContain('');
    await waitFor(() => expect(statusTexts()).toContain('Launching'), {
      timeout: 2000,
    });
    expect(dialog.querySelector('[aria-busy="true"]')).toBeTruthy();
  });

  it('stays on the launch form, capturing nothing, when the save does not publish', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await succeedSave({ processInstance: {}, didPublish: false });

    expect(screen.getByRole('dialog', { name: 'Launch process' })).toBeTruthy();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(utils.invalidateList).not.toHaveBeenCalled();
  });

  it('locks the dialog while the launch is saving', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Launch process' })).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('button', { name: 'Cancel' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('starts the dialog from the saved visibility and saves nothing on Cancel', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase], isPrivate: true });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    expect(isChecked(dialog, /Unlisted/)).toBe(true);

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('closes the launch dialog when a refetch leaves the first phase unready', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    const { rerender } = renderOverview();
    expect(await openLaunchDialog(user)).toBeTruthy();

    seed({
      ...draftWithDescription,
      phases: [{ ...phase, endDate: null }],
    });
    rerender(overview());

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    seed({ ...draftWithDescription, phases: [phase] });
    rerender(overview());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('opens no launch dialog while the first phase is not ready', async () => {
    const user = userEvent.setup();
    seed({
      status: ProcessStatus.DRAFT,
      phases: [{ ...phase, endDate: null }],
    });
    renderOverview();

    await user.click(launchButton());

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('gives a live process Settings, not a launch', () => {
    seed({});
    renderOverview();

    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Launch process' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Manage admins' })).toBeNull();
  });

  it('keeps the app menu, home and Settings in the bar, with no way back or Edit phase', () => {
    seed({ phases: [phase, votePhase], currentStateId: 'vote' });
    renderOverview();

    expect(screen.getByRole('button', { name: 'Toggle sidebar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Back' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit phase' })).toBeNull();
  });

  it.each([ProcessStatus.COMPLETED, ProcessStatus.CANCELLED])(
    'gives a %s process no Settings',
    (status) => {
      seed({ status });
      renderOverview();

      expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    },
  );

  it('edits a draft title in place and keeps a live title read-only', () => {
    seed({ status: ProcessStatus.DRAFT });
    const { unmount } = renderOverview();

    expect(
      screen.getByRole('heading', { name: 'Community Fund', level: 1 }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    ).toBeTruthy();
    unmount();

    seed({});
    renderOverview();

    expect(
      screen.getByRole('heading', { name: 'Community Fund', level: 1 }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Edit Community Fund' }),
    ).toBeNull();
  });

  it('shows a draft read-only while its editing tools load', async () => {
    seed({
      status: ProcessStatus.DRAFT,
      description: 'Plain description',
      phases: [phase, votePhase],
    });
    const release = holdDynamicImports();
    await act(async () => {
      renderOverview();
    });

    expect(
      screen.getByRole('heading', { name: 'Community Fund', level: 1 }),
    ).toBeTruthy();
    expect(screen.getByText('Plain description')).toBeTruthy();
    expect(screen.getByText(votePhase.name)).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Edit Community Fund' }),
    ).toBeNull();

    await act(async () => release());
    expect(
      await screen.findByRole('button', { name: 'Edit Community Fund' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'About the process' }),
    ).toBeTruthy();
  });

  it('saves a renamed draft title on Enter', async () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('Neighbourhood Fund{Enter}');

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      name: 'Neighbourhood Fund',
    });
  });

  it('refuses a draft title below the minimum and says why', async () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('ab{Enter}');

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      'The name needs at least 3 characters.',
    );

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('abc{Enter}');

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      name: 'abc',
    });
  });

  it('shows the latest renamed draft title while it saves', async () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('First Fund{Enter}');
    await user.click(screen.getByRole('button', { name: 'Edit First Fund' }));
    await user.keyboard('Second Fund{Enter}');

    expect(
      screen.getByRole('heading', { name: 'Second Fund', level: 1 }),
    ).toBeTruthy();
  });

  it('keeps the saved draft title when the refetch brings nothing back', async () => {
    seed({ status: ProcessStatus.DRAFT });
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('Neighbourhood Fund{Enter}');
    await succeedSave(
      profile({ status: ProcessStatus.DRAFT, name: 'Neighbourhood Fund' }),
    );
    rerender(overview());

    expect(
      screen.getByRole('heading', { name: 'Neighbourhood Fund', level: 1 }),
    ).toBeTruthy();
    expect(utils.invalidate).toHaveBeenCalledWith({ slug: SLUG });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('puts the draft title back and says so when the rename fails', async () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Edit Community Fund' }),
    );
    await user.keyboard('Neighbourhood Fund{Enter}');

    expect(
      screen.getByRole('heading', { name: 'Neighbourhood Fund', level: 1 }),
    ).toBeTruthy();

    await failSave();

    expect(
      screen.getByRole('heading', { name: 'Community Fund', level: 1 }),
    ).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(utils.setData).not.toHaveBeenCalled();
  });

  it('refetches the process, without a reload, when the banner changes', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add banner' }));
    await user.click(screen.getByRole('button', { name: 'Save banner' }));

    expect(utils.invalidate).toHaveBeenCalledWith({ slug: SLUG }, undefined, {
      cancelRefetch: false,
    });
  });

  it('saves the name from Settings once for Enter and the blur after it', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByRole('textbox', { name: 'Process name' });
    await user.clear(field);
    await user.type(field, 'New Fund{Enter}');
    await user.tab();

    expect(document.activeElement).not.toBe(field);
    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate).toHaveBeenCalledWith(
      { instanceId: 'instance-1', name: 'New Fund' },
      expect.anything(),
    );
  });

  it('retries a Settings rename on the next blur after the save fails', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByRole('textbox', { name: 'Process name' });
    await user.clear(field);
    await user.type(field, 'New Fund{Enter}');
    await failSave();
    await user.tab();

    expect(field).toHaveProperty('value', 'New Fund');
    expect(updateInstance.mutate).toHaveBeenCalledTimes(2);
    expect(updateInstance.mutate).toHaveBeenLastCalledWith(
      { instanceId: 'instance-1', name: 'New Fund' },
      expect.anything(),
    );
  });

  const openSettings = async () => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByRole('textbox', { name: 'Process name' });
    return { user, field };
  };

  it('saves the trimmed name and shows it once saved', async () => {
    seed({});
    const { rerender } = renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, '  New Fund  {Enter}');
    expect(updateInstance.mutate).toHaveBeenCalledWith(
      { instanceId: 'instance-1', name: 'New Fund' },
      expect.anything(),
    );

    seed({ name: 'New Fund' });
    await succeedSave({ name: 'New Fund' });
    rerender(overview());

    expect(field).toHaveProperty('value', 'New Fund');
  });

  it('saves nothing when the name is untouched or only gains spaces', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.click(field);
    await user.tab();
    await user.type(field, '   {Enter}');

    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('follows a rename made elsewhere while the field is untouched', async () => {
    seed({});
    const { rerender } = renderOverview();
    const { field } = await openSettings();

    seed({ name: 'Neighborhood Fund' });
    rerender(overview());

    expect(field).toHaveProperty('value', 'Neighborhood Fund');
  });

  it('does not undo a rename made elsewhere with an edit that changed nothing', async () => {
    seed({});
    const { rerender } = renderOverview();
    const { user, field } = await openSettings();

    await user.type(field, 'x{Backspace}');
    seed({ name: 'Neighborhood Fund' });
    rerender(overview());
    await user.tab();

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(field).toHaveProperty('value', 'Neighborhood Fund');
  });

  it('saves a change back to the old name made while a rename saves', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, 'New Fund{Enter}');
    await user.clear(field);
    await user.type(field, 'Community Fund{Enter}');

    expect(updateInstance.mutate).toHaveBeenCalledTimes(2);
    expect(updateInstance.mutate).toHaveBeenLastCalledWith(
      { instanceId: 'instance-1', name: 'Community Fund' },
      expect.anything(),
    );
  });

  it('does not save on the Enter that confirms an input method candidate', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, 'New Fund');
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });

    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('saves a name of exactly the minimum length', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, 'abc{Enter}');

    expect(updateInstance.mutate).toHaveBeenCalledWith(
      { instanceId: 'instance-1', name: 'abc' },
      expect.anything(),
    );
  });

  it('saves a too-short name once it is long enough', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, 'ab');
    await user.tab();
    await user.type(field, 'cd{Enter}');

    expect(
      screen.queryByText('The name needs at least 3 characters.'),
    ).toBeNull();
    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate).toHaveBeenCalledWith(
      { instanceId: 'instance-1', name: 'abcd' },
      expect.anything(),
    );
  });

  it('keeps a failed rename after switching away and back', async () => {
    seed({});
    renderOverview();
    const { user, field } = await openSettings();

    await user.clear(field);
    await user.type(field, 'New Fund{Enter}');
    await user.click(screen.getByRole('tab', { name: 'Visibility' }));
    await failSave();
    await user.click(screen.getByRole('tab', { name: 'Process details' }));

    expect(
      screen.getByRole('textbox', { name: 'Process name' }),
    ).toHaveProperty('value', 'New Fund');
  });

  it('opens Settings on the details after it closed on another section', async () => {
    seed({});
    renderOverview();
    const { user } = await openSettings();

    await user.click(screen.getByRole('tab', { name: 'Visibility' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Settings' }));

    expect(
      await screen.findByRole('textbox', { name: 'Process name' }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('tab', { name: 'Process details' })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('shows the admins of the process in the Admins section', async () => {
    seed({ profileId: 'profile-7' });
    renderOverview();
    const { user } = await openSettings();

    await user.click(screen.getByRole('tab', { name: 'Admins' }));

    expect(
      screen.getByTestId('admins-panel').getAttribute('data-profile-id'),
    ).toBe('profile-7');
  });

  it('keeps a too-short name out of Settings saves and says why', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const field = await screen.findByRole('textbox', { name: 'Process name' });
    await user.clear(field);
    await user.type(field, 'ab');
    await user.tab();

    expect(
      screen.getByText('The name needs at least 3 characters.'),
    ).toBeTruthy();
    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('saves the visibility as it is chosen', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('tab', { name: 'Visibility' }));
    await user.click(await screen.findByRole('radio', { name: /Unlisted/ }));

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      config: { isPrivate: true },
    });
  });

  it('lets an admin of the owner pick a draft steward from their profiles', async () => {
    query.userProfiles = [
      { id: 'me', name: 'Me' },
      { id: 'org-1', name: 'East Side Collective' },
      { id: 'org-2', name: 'West End Trust' },
    ];
    seed({
      status: ProcessStatus.DRAFT,
      steward: { id: 'org-1', name: 'East Side Collective' },
      owner: { id: 'org-1' },
    });
    renderOverview();
    const user = userEvent.setup();

    const trigger = await screen.findByRole('button', {
      name: 'East Side Collective',
      description: 'Change who is stewarding this',
    });
    await user.click(trigger);
    expect(
      (
        await screen.findByRole('menuitemradio', {
          name: /East Side Collective/,
        })
      ).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen
        .getByRole('menuitemradio', { name: /West End Trust/ })
        .getAttribute('aria-checked'),
    ).toBe('false');
    await user.click(
      screen.getByRole('menuitemradio', { name: /West End Trust/ }),
    );

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      stewardProfileId: 'org-2',
    });
  });

  it('shows the chosen draft steward while it saves', async () => {
    query.userProfiles = [
      { id: 'org-1', name: 'East Side Collective' },
      { id: 'org-2', name: 'West End Trust' },
    ];
    seed({
      status: ProcessStatus.DRAFT,
      steward: { id: 'org-1', name: 'East Side Collective' },
      owner: { id: 'org-1' },
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole('button', { name: 'East Side Collective' }),
    );
    await user.click(
      await screen.findByRole('menuitemradio', { name: /West End Trust/ }),
    );

    const trigger = screen.getByRole('button', { name: /West End Trust/ });
    expect(
      within(trigger).getByRole('status', { name: 'Saving…' }),
    ).toBeTruthy();
    expect(
      trigger.closest('p')?.querySelectorAll('[data-slot="avatar"]'),
    ).toHaveLength(0);

    await succeedSave({ steward: { id: 'org-2', name: 'West End Trust' } });
    expect(trigger.querySelector('[data-slot="avatar"]')).toBeTruthy();
    expect(within(trigger).queryByRole('status')).toBeNull();
  });

  it('lets an admin choose a steward for a draft that has none', async () => {
    query.userProfiles = [
      { id: 'org-1', name: 'East Side Collective' },
      { id: 'org-2', name: 'West End Trust' },
    ];
    seed({ status: ProcessStatus.DRAFT, owner: { id: 'org-1' } });
    renderOverview();
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole('button', { name: 'Choose a steward' }),
    );
    await user.click(
      await screen.findByRole('menuitemradio', { name: /West End Trust/ }),
    );

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      stewardProfileId: 'org-2',
    });
  });

  it('shows no steward prompt to an admin who may not choose one', async () => {
    query.userProfiles = [{ id: 'org-1', name: 'East Side Collective' }];
    seed({ status: ProcessStatus.DRAFT, owner: { id: 'org-9' } });
    renderOverview();

    await screen.findByRole('button', { name: 'Manage admins' });
    expect(
      screen.queryByRole('button', { name: 'Choose a steward' }),
    ).toBeNull();
  });

  it('shows the chosen steward in Settings while it saves and the stored one when it fails', async () => {
    query.userProfiles = [
      { id: 'org-1', name: 'East Side Collective' },
      { id: 'org-2', name: 'West End Trust' },
    ];
    seed({
      steward: { id: 'org-1', name: 'East Side Collective' },
      owner: { id: 'org-1' },
    });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const select = await screen.findByRole('combobox', {
      name: 'Stewarded by',
    });
    await user.click(select);
    await user.click(
      await screen.findByRole('option', { name: /West End Trust/ }),
    );

    expect(select.textContent).toContain('West End Trust');

    await failSave();

    expect(select.textContent).toContain('East Side Collective');
  });

  it('shows the steward as plain text when the admin does not administer the owner', async () => {
    query.userProfiles = [
      { id: 'me', name: 'Me' },
      { id: 'org-1', name: 'East Side Collective' },
    ];
    seed({
      status: ProcessStatus.DRAFT,
      steward: { id: 'org-1', name: 'East Side Collective' },
      owner: { id: 'org-9' },
    });
    renderOverview();

    const name = await screen.findByText('East Side Collective');
    expect(name.closest('button')).toBeNull();
  });

  const aboutField = () =>
    screen.getByRole('textbox', { name: 'About the process' });

  it('edits the About body of a live process behind Edit and saves on Done', async () => {
    seed({ description: 'Plain description' });
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(aboutField());
    await user.type(aboutField(), 'Grants for the neighbourhood');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      overview: { body: paragraphDoc('Grants for the neighbourhood') },
    });
    await succeedSave(
      profile({
        description: 'Plain description',
        body: paragraphDoc('Grants for the neighbourhood'),
      }),
    );
    rerender(overview());
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
    expect(screen.getByTestId('about-viewer').textContent).toContain(
      'Grants for the neighbourhood',
    );
  });

  it('seeds the editor from a legacy HTML body and saves nothing on an unchanged Done', async () => {
    seed({ body: '<p>Legacy body</p>' });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByDisplayValue('<p>Legacy body</p>')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('asks before a dirty edit is abandoned by a click elsewhere', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half a sentence');
    await user.click(screen.getByRole('link', { name: 'Home' }));

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Keep your changes?',
    });
    expect(updateInstance.mutate).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
  });

  it('asks when a dirty edit is abandoned by a click in the About section below the editor', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half a sentence');
    const section = screen
      .getByRole('heading', { name: 'About the process' })
      .closest('section');
    if (!section) {
      throw new Error('About section not found');
    }
    await user.click(section);

    expect(
      await screen.findByRole('alertdialog', { name: 'Keep your changes?' }),
    ).toBeTruthy();
  });

  it('shows the formatting toolbar with the live About editor and keeps the edit when it is clicked', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    expect(screen.queryByRole('toolbar', { name: 'Formatting' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half a sentence');
    await user.click(
      within(screen.getByRole('toolbar', { name: 'Formatting' })).getByRole(
        'button',
        { name: 'Bold' },
      ),
    );

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(aboutField()).toHaveProperty('value', 'Half a sentence');
  });

  it('keeps a dirty About edit when a toolbar menu is clicked outside the editor', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();
    const menu = document.createElement('div');
    menu.dataset.slot = 'popover-content';
    document.body.append(menu);

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Linked');
    await user.click(menu);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(aboutField()).toBeTruthy();
    menu.remove();
  });

  it('commits from Done without asking first', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Ready');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
  });

  it('closes a clean edit silently on a click elsewhere', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('link', { name: 'Home' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
  });

  it('reads a saved About body with the viewer extensions, so link previews survive', async () => {
    seed({});
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'With a preview');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await succeedSave(profile({ body: paragraphDoc('With a preview') }));
    rerender(overview());

    expect(
      screen.getByTestId('about-viewer').getAttribute('data-extensions'),
    ).toBe('viewer-extensions');
  });

  it('replaces the server-rendered About with the saved body, also after reopening', async () => {
    const slot = <p>Server body</p>;
    seed({ body: paragraphDoc('Server body') });
    const { rerender } = renderOverview(false, slot);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(aboutField());
    await user.type(aboutField(), 'Saved body');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await succeedSave(profile({ body: paragraphDoc('Saved body') }));
    rerender(overview(false, slot));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByText('Server body')).toBeNull();
    expect(screen.getByTestId('about-viewer').textContent).toContain(
      'Saved body',
    );
  });

  it('does not ask again about text already being saved', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'First');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await user.click(screen.getByRole('link', { name: 'Home' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
  });

  it('asks again about text whose save failed', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'First');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await failSave();
    await user.click(screen.getByRole('link', { name: 'Home' }));

    expect(
      await screen.findByRole('alertdialog', { name: 'Keep your changes?' }),
    ).toBeTruthy();
  });

  it('reads a cleared About as missing, falling back to the description', () => {
    seed({ description: 'Plain description', body: paragraphDoc('') });
    renderOverview();

    expect(screen.queryByTestId('about-viewer')).toBeNull();
    expect(screen.getByText('Plain description')).toBeTruthy();
  });

  it('shows the empty About state for a cleared body with no description', () => {
    seed({ body: { type: 'doc', content: [{ type: 'paragraph' }] } });
    renderOverview();

    expect(screen.queryByTestId('about-viewer')).toBeNull();
    expect(screen.getByText('No description yet')).toBeTruthy();
  });

  it('starts an edit of a cleared About from the description', async () => {
    seed({ description: 'Plain description', body: '<p></p>' });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));

    expect((aboutField() as HTMLTextAreaElement).value).toContain(
      'Plain description',
    );
  });

  it('closes the live About editor on Done and shows the new text, dimmed, while it saves', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Fresh');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
    const viewer = screen.getByTestId('about-viewer');
    expect(viewer.textContent).toContain('Fresh');
    expect(viewer.closest('[aria-busy="true"]')).toBeTruthy();
    expect(screen.getByText('Saving…')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Edit' }).hasAttribute('disabled'),
    ).toBe(true);

    await succeedSave(profile({ body: paragraphDoc('Fresh') }));

    expect(screen.getByText('Saved')).toBeTruthy();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit' }),
    );
  });

  it('closes the live About editor from Save changes in the prompt before the save lands', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Keep me');
    await user.keyboard('{Escape}');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    );

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
  });

  it('reopens the live About editor with its text when the save fails', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Unsaved');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await failSave();

    expect((aboutField() as HTMLTextAreaElement).value).toContain('Unsaved');
    expect(screen.queryByText('Saving…')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(updateInstance.mutate).toHaveBeenCalledTimes(2);
    expect(updateInstance.mutate.mock.calls[1]?.[0]).toEqual({
      instanceId: 'instance-1',
      overview: { body: paragraphDoc('Unsaved') },
    });
  });
  it('reads and edits the latest About after another admin saves one', async () => {
    seed({ body: paragraphDoc('Mine') });
    const { rerender } = renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(aboutField());
    await user.type(aboutField(), 'Mine, edited');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await succeedSave(profile({ body: paragraphDoc('Mine, edited') }));

    seed({ body: paragraphDoc('Theirs') });
    rerender(overview());

    expect(screen.getByTestId('about-viewer').textContent).toContain('Theirs');
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect((aboutField() as HTMLTextAreaElement).value).toContain('Theirs');
  });

  it('starts an About edit from the plain description when there is no body', async () => {
    seed({ description: 'Grants &amp; more' });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));

    expect((aboutField() as HTMLTextAreaElement).value).toContain(
      'Grants & more',
    );
  });

  it('closes an unchanged About edit on Escape without asking', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    screen.getByRole('button', { name: 'Done' }).focus();
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit' }),
    );
  });

  it('asks before Escape abandons a dirty About edit', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half a sentence');
    await user.keyboard('{Escape}');

    expect(
      await screen.findByRole('alertdialog', { name: 'Keep your changes?' }),
    ).toBeTruthy();
    expect(updateInstance.mutate).not.toHaveBeenCalled();
  });

  it('goes back to the About edit from the Escape prompt without saving', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Still writing');
    await user.keyboard('{Escape}');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep editing' }),
    );

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(aboutField()).toHaveProperty('value', 'Still writing');
  });

  it('discards a dirty About edit from the Escape prompt and returns focus to Edit', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Throwaway');
    screen.getByRole('button', { name: 'Done' }).focus();
    await user.keyboard('{Escape}');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: 'About the process' }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit' }),
    );
  });

  it('asks before a keyboard-followed link abandons a dirty About edit', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half a sentence');
    screen.getByRole('link', { name: 'Home' }).focus();
    await user.keyboard('{Enter}');

    expect(
      await screen.findByRole('alertdialog', { name: 'Keep your changes?' }),
    ).toBeTruthy();
  });

  it('goes back to the About edit from the prompt without saving', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Still writing');
    await user.click(screen.getByRole('link', { name: 'Home' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Keep editing' }),
    );

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(aboutField()).toHaveProperty('value', 'Still writing');
  });

  it('saves a dirty About edit from the prompt', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Keep me');
    await user.click(screen.getByRole('link', { name: 'Home' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' }),
    );

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      overview: { body: paragraphDoc('Keep me') },
    });
  });

  it.each([ProcessStatus.COMPLETED, ProcessStatus.CANCELLED])(
    'reads the About of a %s process without an Edit',
    (status) => {
      seed({ status, description: 'Finished business' });
      renderOverview();

      expect(screen.getByText('Finished business')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    },
  );

  it('does not announce Saved for draft text still waiting to be sent', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      seed({ status: ProcessStatus.DRAFT });
      renderOverview();

      fireEvent.change(aboutField(), { target: { value: 'a' } });
      act(() => vi.advanceTimersByTime(1000));
      expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
      fireEvent.change(aboutField(), { target: { value: 'ab' } });
      await succeedSave(profile({ status: ProcessStatus.DRAFT }));

      expect(screen.queryByText('Saved')).toBeNull();
      expect(screen.getByText('Saving…')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the About editor open on an Escape that closes an input method', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(aboutField(), 'Half');
    fireEvent.keyDown(aboutField(), { key: 'Escape', isComposing: true });
    fireEvent.keyDown(aboutField(), { key: 'Escape', keyCode: 229 });

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(aboutField()).toBeTruthy();
    fireEvent.keyDown(aboutField(), { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('keeps a draft About with text in its editor, with no Edit or Done', () => {
    seed({ status: ProcessStatus.DRAFT, body: paragraphDoc('Grants') });
    renderOverview();

    expect(aboutField()).toBeTruthy();
    expect(screen.queryByTestId('about-viewer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('shows the formatting toolbar with the draft About editor', () => {
    seed({ status: ProcessStatus.DRAFT });
    renderOverview();

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
  });

  it('saves a draft About body after a pause, once, with the last text', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      seed({ status: ProcessStatus.DRAFT });
      renderOverview();

      expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
      fireEvent.change(aboutField(), { target: { value: 'a' } });
      fireEvent.change(aboutField(), { target: { value: 'ab' } });
      vi.advanceTimersByTime(999);
      expect(updateInstance.mutate).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);

      expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
      expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
        instanceId: 'instance-1',
        overview: { body: paragraphDoc('ab') },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends a draft About edit when the page is left inside the pause', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      seed({ status: ProcessStatus.DRAFT });
      const { unmount } = renderOverview();

      fireEvent.change(aboutField(), { target: { value: 'gone' } });
      expect(updateInstance.mutate).not.toHaveBeenCalled();
      unmount();

      expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
      expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
        instanceId: 'instance-1',
        overview: { body: paragraphDoc('gone') },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the launch as soon as the draft About is cleared, before it saves', () => {
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();
    expect(launchButton().getAttribute('aria-disabled')).toBe('false');

    fireEvent.change(aboutField(), { target: { value: '' } });

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    const launch = launchButton();
    expect(launch.getAttribute('aria-disabled')).toBe('true');
    expect(hintOf(launch)).toBe('“About the process” is required for launch.');
  });

  it('allows the launch as soon as the draft About has text, before it saves', () => {
    seed({ ...draftWithDescription, phases: [phase], description: null });
    renderOverview();
    expect(launchButton().getAttribute('aria-disabled')).toBe('true');

    fireEvent.change(aboutField(), { target: { value: 'Grants' } });

    expect(updateInstance.mutate).not.toHaveBeenCalled();
    expect(launchButton().getAttribute('aria-disabled')).toBe('false');
  });

  it('sends a waiting draft About edit when Launch is pressed', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    fireEvent.change(aboutField(), { target: { value: 'Grants' } });
    expect(updateInstance.mutate).not.toHaveBeenCalled();
    await openLaunchDialog(user);

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      overview: { body: paragraphDoc('Grants') },
    });
  });

  it('says the About is missing when the server refuses a launch over it', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase], description: null });
    renderOverview();

    fireEvent.change(aboutField(), { target: { value: 'Grants' } });
    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    await act(() =>
      updateInstance.fail(
        Object.assign(new Error('refused'), { data: { httpStatus: 400 } }),
      ),
    );

    expect(toast.error).toHaveBeenCalledWith(
      '“About the process” is required for launch.',
    );
  });

  it('reloads the process when the server refuses a launch', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    utils.invalidate.mockClear();
    await act(() =>
      updateInstance.fail(
        Object.assign(new Error('refused'), { data: { httpStatus: 400 } }),
      ),
    );

    expect(utils.invalidate).toHaveBeenCalledWith({ slug: SLUG });
  });

  it('does not reload the process when a launch fails on the network', async () => {
    const user = userEvent.setup();
    seed({ ...draftWithDescription, phases: [phase] });
    renderOverview();

    const dialog = await openLaunchDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Launch' }));
    utils.invalidate.mockClear();
    await act(() => updateInstance.fail());

    expect(utils.invalidate).not.toHaveBeenCalled();
  });

  it('shows the chosen visibility while it saves and the saved one when it fails', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('tab', { name: 'Visibility' }));
    await user.click(await screen.findByRole('radio', { name: /Unlisted/ }));

    expect(
      screen
        .getByRole('radio', { name: /Unlisted/ })
        .getAttribute('aria-checked'),
    ).toBe('true');

    await failSave();

    expect(
      screen
        .getByRole('radio', { name: /Listed/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('locks the visibility while it saves, even after Settings closes and reopens', async () => {
    seed({});
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('tab', { name: 'Visibility' }));
    await user.click(await screen.findByRole('radio', { name: /Unlisted/ }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('tab', { name: 'Visibility' }));
    await user.click(screen.getByRole('radio', { name: /Listed/ }));

    expect(updateInstance.mutate).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole('radio', { name: /Listed/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('makes an unlisted process public', async () => {
    seed({ isPrivate: true });
    renderOverview();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('tab', { name: 'Visibility' }));
    await user.click(await screen.findByRole('radio', { name: /Listed/ }));

    expect(updateInstance.mutate.mock.calls[0]?.[0]).toEqual({
      instanceId: 'instance-1',
      config: { isPrivate: false },
    });
  });

  it('names the banner control by whether there is a banner', () => {
    seed({});
    const { unmount } = renderOverview();

    expect(screen.getByRole('button', { name: 'Add banner' })).toBeTruthy();
    unmount();

    seed({ heroImage: 'instance-1/overview/hero.jpg' });
    renderOverview();

    expect(screen.getByRole('button', { name: 'Edit banner' })).toBeTruthy();
  });

  describe('updates toggle', () => {
    const updatesToggle = () =>
      screen.queryByRole('button', { name: 'Toggle updates panel' });

    it.each([
      ['an admin', { admin: true, read: false }],
      ['a reader', { admin: false, read: true }],
    ])('shows %s the updates toggle', (_viewer, access) => {
      seed({ access });
      renderOverview();

      expect(updatesToggle()).toBeTruthy();
    });

    it('hides the updates toggle from a viewer who cannot read updates', () => {
      seed({ access: { admin: false, read: false } });
      renderOverview();

      expect(updatesToggle()).toBeNull();
    });

    it('keeps the updates toggle off a draft', () => {
      seed({ status: ProcessStatus.DRAFT });
      renderOverview();

      expect(updatesToggle()).toBeNull();
    });
  });

  describe('top bar by viewer', () => {
    const participant = { admin: false, read: true };
    const publicParticipant = { ...participant, submitProposals: true };

    it('gives a participant no Settings on a live process', () => {
      seed({ access: participant });
      renderOverview();

      expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    });

    it('gives a participant the app bar on a draft, without Launch or Manage admins', () => {
      seed({ status: ProcessStatus.DRAFT, access: participant });
      renderOverview();

      expect(
        screen.queryByRole('button', { name: 'Launch process' }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: 'Manage admins' }),
      ).toBeNull();
      expect(screen.queryByRole('link', { name: 'Save and exit' })).toBeNull();
    });

    it('gives a network member the app menu, the home link and their account menu', () => {
      seed({ access: participant });
      renderOverview();

      expect(
        screen.getByRole('button', { name: 'Toggle sidebar' }),
      ).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
      expect(screen.getByTestId('sidebar-nav')).toBeTruthy();
      expect(screen.getByTestId('account-menu')).toBeTruthy();
      expect(
        screen.queryByRole('link', { name: 'Feature Requests & Support' }),
      ).toBeNull();
    });

    it.each([
      ['a logged-out', null],
      ['an anonymous', { currentProfile: { id: 'guest' }, isAnonymous: true }],
    ])(
      'gives %s viewer no app menu, a plain logo, support and Log in',
      (_viewer, user) => {
        viewer.user = user;
        seed({ access: participant });
        renderOverview();

        expect(
          screen.queryByRole('button', { name: 'Toggle sidebar' }),
        ).toBeNull();
        expect(screen.queryByRole('link', { name: 'Home' })).toBeNull();
        expect(screen.queryByTestId('sidebar-nav')).toBeNull();
        expect(
          screen.getByRole('link', { name: 'Feature Requests & Support' }),
        ).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy();
        expect(screen.queryByTestId('account-menu')).toBeNull();
      },
    );

    it('offers a logged-out viewer Join on a public process', () => {
      viewer.user = null;
      seed({ access: publicParticipant });
      renderOverview();

      expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Log in' })).toBeNull();
    });

    it('keeps a signed-in member on their account menu on a public process', () => {
      seed({ access: publicParticipant });
      renderOverview();

      expect(screen.getByTestId('account-menu')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Join' })).toBeNull();
    });
  });
});

describe('ProcessAdminOverview for a participant', () => {
  const collectPhase = { ...phase, rules: { proposals: { submit: true } } };

  it('shows a draft without its editing controls', () => {
    query.userProfiles = [{ id: 'org-1', name: 'East Side Collective' }];
    seed({
      access: { admin: false, read: true },
      status: ProcessStatus.DRAFT,
      phases: [phase, developPhase],
      steward: { id: 'org-1', name: 'East Side Collective' },
      owner: { id: 'org-1' },
    });
    renderOverview();

    expect(
      screen.queryByRole('button', { name: 'Edit Community Fund' }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add banner' })).toBeNull();
    expect(
      screen.queryByRole('button', {
        description: 'Change who is stewarding this',
      }),
    ).toBeNull();
    expect(
      screen.getByText('East Side Collective', { selector: 'bdi' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a phase' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit phases' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('lists the phases without setup or links to their editors', () => {
    seed({
      access: { admin: false, read: true },
      status: ProcessStatus.DRAFT,
      phases: [phase, developPhase],
    });
    renderOverview();

    expect(screen.getByText('Submit')).toBeTruthy();
    expect(screen.getByText('Develop')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Submit|Develop/ })).toBeNull();
    expect(screen.queryByText('Set up')).toBeNull();
    expect(query.formRequests).toEqual([]);
  });

  it('leaves out the sections that have nothing to show', () => {
    seed({ access: { admin: false, read: true }, status: ProcessStatus.DRAFT });
    renderOverview();

    expect(screen.queryByText('Process Overview')).toBeNull();
    expect(screen.queryByText('About the process')).toBeNull();
    expect(screen.queryByText('No pinned resources')).toBeNull();
    expect(screen.queryByText('No description yet')).toBeNull();
  });

  it('shows the About text to read, not to edit', () => {
    seed({
      access: { admin: false, read: true },
      status: ProcessStatus.DRAFT,
      description: 'Funding for neighbourhood projects',
    });
    renderOverview();

    expect(screen.getByText('About the process')).toBeTruthy();
    expect(screen.getByText('Funding for neighbourhood projects')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows the develop placeholder as a plain upcoming phase', () => {
    seed({
      access: { admin: false, read: true },
      phases: [collectPhase, resultsPhase],
      currentStateId: 'submit',
      developPlaceholder: { beforePhaseId: 'results' },
      templateId: 'composed:pb',
    });
    renderOverview(true);

    expect(screen.getByText('Proposal development')).toBeTruthy();
    expect(screen.getByText('Dates to come')).toBeTruthy();
    expect(screen.queryByText('Coming soon')).toBeNull();
    expect(screen.queryByRole('button', { name: /Learn more/ })).toBeNull();
  });

  it.each([
    ['composed:grant', 'Application development'],
    ['composed:other', 'Submission development'],
  ])('names the develop placeholder of a %s process %s', (templateId, name) => {
    seed({
      access: { admin: false, read: true },
      phases: [collectPhase, resultsPhase],
      currentStateId: 'submit',
      developPlaceholder: { beforePhaseId: 'results' },
      templateId,
    });
    renderOverview(true);

    expect(screen.getByText(name)).toBeTruthy();
  });

  it('hides a skipped develop placeholder', () => {
    seed({
      access: { admin: false, read: true },
      phases: [collectPhase, resultsPhase],
      currentStateId: 'results',
      developPlaceholder: { beforePhaseId: 'results' },
    });
    renderOverview(true);

    expect(screen.getByText('Results')).toBeTruthy();
    expect(screen.queryByText('Development')).toBeNull();
    expect(screen.queryByText('Skipped')).toBeNull();
  });
});

describe('ProcessAdminOverview hero for a participant', () => {
  const collectPhase = { ...phase, rules: { proposals: { submit: true } } };

  it('offers to start a proposal while the current phase takes them', async () => {
    seed({
      access: { admin: false, read: true, submitProposals: true },
      phases: [collectPhase],
      currentStateId: 'submit',
    });
    renderOverview(true);
    const user = userEvent.setup();

    expect(
      screen.getByRole('link', { name: 'View proposals' }).getAttribute('href'),
    ).toContain(`/decisions/${SLUG}/current`);
    await user.click(screen.getByRole('button', { name: 'Start a proposal' }));
    expect(createProposal).toHaveBeenCalled();
  });

  it.each([
    ['without submit access', { access: { admin: false, read: true } }, true],
    ['when the phase takes none', { phases: [phase] }, true],
    ['before the process opens', {}, false],
  ])('offers no new proposal %s', (_case, options, isOpen) => {
    seed({
      access: { admin: false, read: true, submitProposals: true },
      phases: [collectPhase],
      currentStateId: 'submit',
      ...options,
    });
    renderOverview(isOpen);

    expect(
      screen.queryByRole('button', { name: 'Start a proposal' }),
    ).toBeNull();
  });

  it('shows the subhead', () => {
    seed({
      access: { admin: false, read: true },
      subhead: 'Ideas for the east side',
    });
    renderOverview();

    expect(screen.getByText('Ideas for the east side')).toBeTruthy();
  });

  it('names the owner as steward when the process has none', () => {
    seed({
      access: { admin: false, read: true },
      owner: { id: 'org-1', name: 'East Side Collective', slug: 'east-side' },
    });
    renderOverview();

    const name = screen.getByText('East Side Collective', { selector: 'bdi' });
    expect(name.closest('span')?.textContent).toBe(
      'Stewarded by East Side Collective',
    );
  });
});

describe('ProcessAdminOverview in translation', () => {
  const translated = {
    name: 'Fondo Comunitario',
    overviewDescription: 'Ideas para el lado este',
    overviewBody: '<p>Sobre el proceso</p>',
    phases: [{ id: 'submit', name: 'Enviar' }],
    resources: {},
  };
  const seedTranslated = (isAdmin: boolean) => {
    seed({
      access: { admin: isAdmin, read: true },
      phases: [phase],
      subhead: 'Ideas for the east side',
      description: 'About the process in English',
    });
    translation.current = translated;
  };

  it('shows a participant the translated title, subhead, About and phase names', () => {
    seedTranslated(false);
    renderOverview();

    expect(screen.getByText('Translate link')).toBeTruthy();
    expect(screen.getByText('Fondo Comunitario')).toBeTruthy();
    expect(screen.getByText('Ideas para el lado este')).toBeTruthy();
    expect(screen.getByText('Sobre el proceso')).toBeTruthy();
    expect(screen.getByText('Enviar')).toBeTruthy();
    expect(screen.queryByText('Submit')).toBeNull();
  });

  it('keeps the source name where the translation has none', () => {
    seedTranslated(false);
    translation.current = { ...translated, name: undefined };
    renderOverview();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Community Fund' }),
    ).toBeTruthy();
  });

  it('shows an admin the source text and no translate link', () => {
    seedTranslated(true);
    renderOverview();

    expect(screen.queryByText('Translate link')).toBeNull();
    expect(screen.queryByText('Fondo Comunitario')).toBeNull();
    expect(screen.queryByText('Enviar')).toBeNull();
    expect(screen.getByText('Ideas for the east side')).toBeTruthy();
    expect(screen.getByText('Submit')).toBeTruthy();
  });
});

describe('ProcessAdminOverview inside the decision translation provider', () => {
  const SPANISH =
    'Proponemos construir una huerta comunitaria en el parque central del barrio para que las familias tengan alimentos frescos.';

  afterEach(() => {
    translation.isReal = false;
    translation.response = null;
  });

  it("translates a participant's hero, About and phases from the link", async () => {
    translation.isReal = true;
    translation.response = {
      name: 'Community Garden Fund',
      overviewDescription: 'We propose a community garden in the central park.',
      description: 'About the process in English',
      phases: [{ id: 'submit', name: 'Submit ideas' }],
      sourceLocale: 'ES',
      targetLocale: 'en',
    };
    seed({
      access: { admin: false, read: true },
      name: 'Fondo de Huertas',
      phases: [{ ...phase, name: 'Enviar ideas' }],
      subhead: SPANISH,
      description: 'Sobre el proceso en español',
    });
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <DecisionTranslationProvider
          decisionProfileId="profile-1"
          detectionText={SPANISH}
        >
          <ProcessAdminOverview slug={SLUG} isOpen={false} aboutSlot={null} />
        </DecisionTranslationProvider>
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'See translation' }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Community Garden Fund',
      }),
    ).toBeTruthy();
    expect(
      screen.getByText('We propose a community garden in the central park.'),
    ).toBeTruthy();
    expect(screen.getByText('About the process in English')).toBeTruthy();
    expect(screen.getByText('Submit ideas')).toBeTruthy();
  });
});
