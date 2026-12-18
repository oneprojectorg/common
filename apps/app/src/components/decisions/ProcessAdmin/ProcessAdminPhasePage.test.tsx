// @vitest-environment jsdom
import type {
  DecisionPhase,
  PhaseInvitee,
  PhaseInviteeCounts,
} from '@op/api/encoders';
import {
  type FormJsonSchema,
  reviewFormJsonSchemaSchema,
} from '@op/common/client';
import { APP_NAME } from '@op/core';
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { AppCalendarLocaleProvider } from '../../../lib/i18n/AppCalendarLocaleProvider';
import en from '../../../lib/i18n/dictionaries/en.json';
import {
  OVERALL_RECOMMENDATION_KEY,
  addCriterion,
  createEmptyReviewFormSchema,
  enableOverallRecommendation,
  getCriteria,
  getCriterion,
  setRatingMaximum,
  updateCriterionLabel,
  updateScoreLabel,
} from '../reviewFormSchema';
import { ProcessAdminPhasePage } from './ProcessAdminPhasePage';
import type { RubricSourceDecision } from './rubricSources';
import { usePhaseDraftStore } from './usePhaseDraft';
import { usePhaseListChangeStore } from './usePhaseInvitees';

interface SaveHook {
  onError?: (error: Error) => void;
}

interface Save {
  input: unknown;
  onSuccess: () => void;
  onFailure: () => void;
}

interface SavedPhase {
  id: string;
  name: string;
  data: Record<string, unknown>;
}

interface CachedDecision {
  name: string;
  processInstance: {
    id: string;
    phases: DecisionPhase[];
    status: string;
    currentStateId: string | null;
    instanceData: {
      config: unknown;
      phases?: undefined;
      proposalTemplate?: FormJsonSchema;
      templateId?: string;
    };
  };
}

interface InviteeListInput {
  phaseId: string;
  status?: PhaseInvitee['status'];
}

interface InviteePages {
  pages: { items: PhaseInvitee[]; next: string | null }[];
  pageParams: unknown[];
}

interface InviteeRef {
  phaseId: string;
  email: string;
}

type WriteName = 'add' | 'resend' | 'remove' | 'copy' | 'send' | 'delete';

const { query, server, utils, toast, logger, navigation, posthog, linkStatus } =
  vi.hoisted(() => {
    const query: {
      phases: DecisionPhase[];
      status: string;
      currentStateId: string | null;
      config:
        | {
            reviewsAllowRevisions?: boolean;
            reviewsPolicy?: 'full_coverage' | 'single_reviewer' | 'none';
          }
        | undefined;
      phaseForm: FormJsonSchema | undefined;
      phaseFormId: string | null;
      instanceFormSchema: FormJsonSchema | undefined;
      templateId: string | undefined;
      error: Error | null;
      pending: boolean;
      submittedCounts: number[];
      isSubmittedCountUnknown: boolean;
      /** A refresh of the cached count in flight, or one that failed. */
      submittedCountRefresh: 'none' | 'fetching' | 'error';
      saveHook: SaveHook;
      saves: Save[];
      searchResults: {
        results: { id: string; name: string; user: { email: string } }[];
      }[];
      decisions: RubricSourceDecision[];
      decisionsLoading: Promise<void> | null;
      decisionsError: Error | null;
      invitees: Record<string, PhaseInvitee[]>;
      /** The name of each address that has an account. */
      accounts: Record<string, string>;
      listError: Error | null;
      /** How long a write to the cached list takes to reach its readers, as TanStack's notify scheduler defers it. Null is at once. */
      cacheWriteDelay: number | null;
      listReads: string[];
      listInputs: InviteeListInput[];
      countReads: string[];
      /** How many people the server gives per page. */
      pageSize: number;
      /** The last read of a next page failed. */
      nextPageFailed: boolean;
      writes: { name: WriteName; input: unknown }[];
      failing: WriteName[];
    } = {
      phases: [],
      status: 'draft',
      currentStateId: null,
      config: undefined,
      phaseForm: undefined,
      phaseFormId: null,
      instanceFormSchema: undefined,
      templateId: undefined,
      error: null,
      pending: false,
      submittedCounts: [],
      isSubmittedCountUnknown: false,
      submittedCountRefresh: 'none',
      saveHook: {},
      saves: [],
      searchResults: [],
      decisions: [],
      decisionsLoading: null,
      decisionsError: null,
      invitees: {},
      accounts: {},
      listError: null,
      cacheWriteDelay: null,
      listReads: [],
      listInputs: [],
      countReads: [],
      pageSize: 50,
      nextPageFailed: false,
      writes: [],
      failing: [],
    };

    class ServerError extends Error {
      data: { httpStatus: number };

      constructor(httpStatus: number) {
        super(`HTTP ${httpStatus}`);
        this.data = { httpStatus };
      }
    }

    /** Stands in for the query cache: a write to it renders its readers again, as a cache write or a channel refresh does. */
    const server = {
      ServerError,
      version: 0,
      listeners: new Set<() => void>(),
      unanswered: new Array<() => unknown>(),
      subscribe: (listener: () => void) => {
        server.listeners.add(listener);
        return () => {
          server.listeners.delete(listener);
        };
      },
      getVersion: () => server.version,
      changed: () => {
        server.version += 1;
        server.listeners.forEach((listener) => listener());
      },
      receive: (name: WriteName, input: unknown, answer: () => unknown) => {
        query.writes.push({ name, input });
        server.unanswered.push(answer);
      },
      fail: (name: WriteName) =>
        query.failing.includes(name) ? new ServerError(500) : null,
      decision: (): CachedDecision => ({
        name: 'Community Fund',
        processInstance: {
          id: 'instance-1',
          phases: query.phases,
          status: query.status,
          currentStateId: query.currentStateId,
          instanceData: {
            config: query.config,
            templateId: query.templateId,
            ...(query.instanceFormSchema && {
              proposalTemplate: query.instanceFormSchema,
            }),
          },
        },
      }),
    };

    return {
      query,
      server,
      utils: {
        decision: {
          getPhaseFormSchemas: {
            invalidate: vi.fn((_input: unknown, _options?: unknown) =>
              Promise.resolve(),
            ),
          },
        },
      },
      toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
      logger: { error: vi.fn() },
      navigation: { push: vi.fn(), replace: vi.fn() },
      posthog: { capture: vi.fn() },
      linkStatus: { pending: false },
    };
  });

type PhaseForm = {
  id: string | null;
  name: null;
  type: 'proposal' | 'review';
  schema: FormJsonSchema;
};

type AssignmentsData = {
  reviewers: { submittedCount: number }[];
  eligibleReviewers: never[];
  proposals: never[];
};

vi.mock('@op/api/client', async () => {
  const { useRef, useState, useSyncExternalStore } = await import('react');
  const useServerData = () =>
    useSyncExternalStore(server.subscribe, server.getVersion);
  /** One invitee row's write: pending per caller, answering through the callbacks of the caller's last render. */
  const useRowWrite = (
    name: 'resend' | 'remove',
    hook: { onSuccess: () => void; onError: (error: Error) => void },
  ) => {
    const [isPending, setPending] = useState(false);
    const latest = useRef(hook);
    latest.current = hook;

    return {
      isPending,
      mutate: (input: InviteeRef) => {
        setPending(true);
        server.receive(name, input, () => {
          setPending(false);
          const error = server.fail(name);
          if (error) {
            latest.current.onError(error);
          } else {
            latest.current.onSuccess();
          }
        });
      },
    };
  };
  const readInvitees = ({ phaseId, status }: InviteeListInput) =>
    (query.invitees[phaseId] ?? []).filter(
      (person) => !status || person.status === status,
    );
  const readCounts = (phaseId: string): PhaseInviteeCounts => {
    const items = readInvitees({ phaseId });
    const count = (status: PhaseInvitee['status']) =>
      items.filter((item) => item.status === status).length;
    return {
      phaseId,
      total: items.length,
      added: count('added'),
      invited: count('invited'),
      joined: count('joined'),
      inviteeCount: items.filter((item) => item.source === 'invited').length,
    };
  };
  const readPhaseForms = (phaseId: string): PhaseForm[] => {
    // As the server: only the phase's own review form.
    const rubric = query.phases.find(
      (phase) => phase.phaseId === phaseId,
    )?.reviewFormSchema;
    return [
      ...(query.phaseForm
        ? [
            {
              id: query.phaseFormId,
              name: null,
              type: 'proposal' as const,
              schema: query.phaseForm,
            },
          ]
        : []),
      ...(rubric
        ? [{ id: null, name: null, type: 'review' as const, schema: rubric }]
        : []),
    ];
  };
  // A read again from the server reaches the readers as a cache write does.
  const invalidate = async () => server.changed();

  return {
    isTRPCClientError: (error: unknown) => error instanceof server.ServerError,
    trpc: {
      useUtils: () => ({
        decision: {
          getDecisionBySlug: {
            setData: (
              _input: unknown,
              update: (current: CachedDecision) => CachedDecision,
            ) => {
              query.phases = update(server.decision()).processInstance.phases;
              server.changed();
            },
            invalidate: async () => {},
          },
          getPhaseFormSchemas: utils.decision.getPhaseFormSchemas,
          listPhaseInvitees: {
            invalidate,
            getInfiniteData: (input: InviteeListInput): InviteePages => ({
              pages: [{ items: readInvitees(input), next: null }],
              pageParams: [null],
            }),
            // Every loaded page of one status: whoever the update drops leaves the list.
            setInfiniteData: (
              input: InviteeListInput,
              update: (current: InviteePages) => InviteePages,
            ) => {
              const write = () => {
                const before = readInvitees(input);
                const kept = update({
                  pages: [{ items: before, next: null }],
                  pageParams: [null],
                }).pages.flatMap((page) => page.items);
                const dropped = before.filter(
                  (person) => !kept.includes(person),
                );
                if (dropped.length === 0) {
                  return;
                }
                query.invitees[input.phaseId] = (
                  query.invitees[input.phaseId] ?? []
                ).filter((person) => !dropped.includes(person));
                server.changed();
              };
              if (query.cacheWriteDelay === null) {
                write();
              } else {
                setTimeout(write, query.cacheWriteDelay);
              }
            },
          },
          // The counts here are always those of the list, so a write to them changes nothing.
          getPhaseInviteeCounts: { invalidate, setData: () => {} },
        },
      }),
      useSuspenseQueries: (
        build: (queries: {
          decision: {
            getPhaseFormSchemas: (input: {
              phaseId: string;
              type: 'proposal' | 'review';
            }) => { formSchemas: PhaseForm[] };
          };
        }) => unknown[],
      ) => {
        useServerData();
        return [
          build({
            decision: {
              getPhaseFormSchemas: ({ phaseId, type }) => ({
                formSchemas: readPhaseForms(phaseId).filter(
                  (form) => form.type === type,
                ),
              }),
            },
          }),
        ];
      },
      profile: {
        search: {
          useQuery: () => ({
            data: query.searchResults,
            isFetching: false,
            isError: false,
          }),
        },
      },
      decision: {
        getPhaseFormSchemas: {
          useSuspenseQuery: ({ phaseId }: { phaseId: string }) => {
            useServerData();
            return [{ formSchemas: readPhaseForms(phaseId) }];
          },
        },
        getDecisionBySlug: {
          useSuspenseQuery: () => {
            useServerData();
            if (query.error) {
              throw query.error;
            }
            return [server.decision()];
          },
        },
        listDecisionProfiles: {
          useSuspenseQuery: () => {
            if (query.decisionsLoading) {
              throw query.decisionsLoading;
            }
            if (query.decisionsError) {
              throw query.decisionsError;
            }
            return [{ items: query.decisions }];
          },
        },
        listPhaseReviewAssignments: {
          useSuspenseQuery: (
            _input: unknown,
            options?: { select: (data: AssignmentsData) => unknown },
          ) => {
            const data: AssignmentsData = {
              reviewers: query.submittedCounts.map((submittedCount) => ({
                submittedCount,
              })),
              eligibleReviewers: [],
              proposals: [],
            };
            return [options ? options.select(data) : data];
          },
          useQuery: (
            _input: unknown,
            options: {
              enabled: boolean;
              select: (data: AssignmentsData) => unknown;
            },
          ) => ({
            data:
              options.enabled && !query.isSubmittedCountUnknown
                ? options.select({
                    reviewers: query.submittedCounts.map((submittedCount) => ({
                      submittedCount,
                    })),
                    eligibleReviewers: [],
                    proposals: [],
                  })
                : undefined,
            isFetching: query.submittedCountRefresh === 'fetching',
            isError: query.submittedCountRefresh === 'error',
          }),
        },
        deletePhase: {
          useMutation: (hook: {
            onSuccess: () => void;
            onError: (error: Error) => void;
          }) => ({
            isPending: false,
            mutate: (
              input: { phaseId: string },
              callbacks: { onSuccess: () => void; onSettled: () => void },
            ) =>
              server.receive('delete', input, () => {
                const failure = server.fail('delete');
                if (failure) {
                  hook.onError(failure);
                } else {
                  query.phases = query.phases.filter(
                    (phase) => phase.id !== input.phaseId,
                  );
                  hook.onSuccess();
                  callbacks.onSuccess();
                }
                callbacks.onSettled();
              }),
          }),
        },
        updatePhase: {
          useMutation: (
            hook: SaveHook & { onSuccess?: (saved: SavedPhase) => unknown },
          ) => ({
            isPending: query.pending,
            mutateAsync: (input: unknown) => {
              query.saveHook = hook;
              return new Promise<void>((resolve, reject) => {
                query.saves.push({
                  input,
                  onSuccess: () => resolve(),
                  onFailure: () => reject(new Error('save failed')),
                });
              });
            },
          }),
        },
        listPhaseInvitees: {
          usePrefetchInfiniteQuery: () => {},
          useSuspenseInfiniteQuery: (input: InviteeListInput) => {
            useServerData();
            // How many pages each status has loaded.
            const [loaded, setLoaded] = useState<Record<string, number>>({});
            const key = input.status ?? 'all';
            query.listReads.push(input.phaseId);
            query.listInputs.push(input);
            if (query.listError) {
              throw query.listError;
            }
            const matching = readInvitees(input);
            const shown = (loaded[key] ?? 1) * query.pageSize;
            const hasNextPage = matching.length > shown;
            return [
              {
                pages: [
                  {
                    items: matching.slice(0, shown),
                    next: hasNextPage ? 'next' : null,
                  },
                ],
                pageParams: [null],
              },
              {
                hasNextPage,
                isFetchingNextPage: false,
                isFetchNextPageError: query.nextPageFailed && hasNextPage,
                fetchNextPage: async () =>
                  setLoaded((current) => ({
                    ...current,
                    [key]: (current[key] ?? 1) + 1,
                  })),
              },
            ];
          },
        },
        getPhaseInviteeCounts: {
          // The save button's read: it does not suspend and is not counted as a read of the tab.
          useQuery: (
            { phaseIds }: { phaseIds: string[] },
            options: {
              enabled: boolean;
              select: (data: { items: PhaseInviteeCounts[] }) => unknown;
            },
          ) => {
            useServerData();
            return {
              data:
                options.enabled && !query.listError
                  ? options.select({ items: phaseIds.map(readCounts) })
                  : undefined,
            };
          },
          useSuspenseQuery: ({ phaseIds }: { phaseIds: string[] }) => {
            useServerData();
            query.countReads.push(...phaseIds);
            if (query.listError) {
              throw query.listError;
            }
            return [{ items: phaseIds.map(readCounts) }];
          },
        },
        addPhaseInvitee: {
          useMutation: (hook: { onError: (error: Error) => void }) => ({
            mutateAsync: (input: { phaseId: string; email: string }) =>
              new Promise<PhaseInvitee>((resolve, reject) =>
                server.receive('add', input, () => {
                  const email = input.email.toLowerCase();
                  const failure = server.fail('add');
                  if (failure) {
                    hook.onError(failure);
                    reject(failure);
                    return;
                  }
                  const added: PhaseInvitee = {
                    email,
                    name: query.accounts[email] ?? null,
                    profile: null,
                    // A draft sends at the launch; a live process when the phase is saved.
                    status: query.status === 'draft' ? 'invited' : 'added',
                    source: 'invited',
                    at: new Date().toISOString(),
                  };
                  // The page writes nothing here: the list's channel reads it again.
                  const current = query.invitees[input.phaseId] ?? [];
                  if (!current.some((person) => person.email === email)) {
                    query.invitees[input.phaseId] = [
                      ...current.filter(
                        (person) => person.source === 'invited',
                      ),
                      added,
                      ...current.filter(
                        (person) => person.source !== 'invited',
                      ),
                    ];
                  }
                  server.changed();
                  resolve(added);
                }),
              ),
          }),
        },
        resendPhaseInvite: {
          useMutation: (hook: {
            onSuccess: () => void;
            onError: (error: Error) => void;
          }) => useRowWrite('resend', hook),
        },
        removePhaseInvitee: {
          useMutation: (hook: {
            onSuccess: () => void;
            onError: (error: Error) => void;
          }) => useRowWrite('remove', hook),
        },
        sendPhaseInvites: {
          useMutation: (hook: {
            onSuccess: (
              sent: { invitedCount: number },
              input: { phaseId: string },
            ) => void;
            onError: (error: Error) => void;
          }) => {
            const [isPending, setPending] = useState(false);
            const latest = useRef(hook);
            latest.current = hook;

            return {
              isPending,
              mutate: (input: { phaseId: string }) => {
                setPending(true);
                server.receive('send', input, () => {
                  setPending(false);
                  const error = server.fail('send');
                  if (error) {
                    latest.current.onError(error);
                    return;
                  }
                  const current = query.invitees[input.phaseId] ?? [];
                  query.invitees[input.phaseId] = current.map((person) =>
                    person.status === 'added'
                      ? { ...person, status: 'invited' }
                      : person,
                  );
                  // The page writes nothing here: the list's channel reads it again.
                  server.changed();
                  latest.current.onSuccess(
                    {
                      invitedCount: current.filter(
                        (person) => person.status === 'added',
                      ).length,
                    },
                    input,
                  );
                });
              },
            };
          },
        },
        copyPhaseInvitees: {
          useMutation: (hook: { onError: (error: Error) => void }) => {
            const [isPending, setPending] = useState(false);

            return {
              isPending,
              mutate: (
                input: { phaseId: string; sourcePhaseId: string },
                callbacks: {
                  onSuccess: (copied: { addedCount: number }) => void;
                },
              ) => {
                setPending(true);
                server.receive('copy', input, () => {
                  setPending(false);
                  const error = server.fail('copy');
                  if (error) {
                    hook.onError(error);
                    return;
                  }
                  const current = readInvitees({ phaseId: input.phaseId });
                  const listed = current.filter(
                    (person) => person.source === 'invited',
                  );
                  const missing = readInvitees({
                    phaseId: input.sourcePhaseId,
                  }).filter(
                    (person) =>
                      person.source === 'invited' &&
                      !listed.some((invitee) => invitee.email === person.email),
                  );
                  // The page writes nothing here: the list's channel reads it again.
                  query.invitees[input.phaseId] = [
                    ...listed,
                    ...missing,
                    ...current.filter(
                      (person) =>
                        person.source === 'participant' &&
                        !missing.some(
                          (invitee) => invitee.email === person.email,
                        ),
                    ),
                  ];
                  server.changed();
                  callbacks.onSuccess({ addedCount: missing.length });
                });
              },
            };
          },
        },
      },
    },
  };
});
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({ logger }));
vi.mock('posthog-js/react', () => ({ usePostHog: () => posthog }));

// The i18n Link prefetches through the app router, which a unit test has none of.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({
    prefetch: () => {},
    push: navigation.push,
    replace: navigation.replace,
    refresh: () => {},
  }),
  usePathname: () => '/',
}));
vi.mock('next/link', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLinkStatus: () => linkStatus,
}));
// Every flag is on unless a test turns it off.
const featureFlags = vi.hoisted(() => ({ off: new Set<string>() }));
vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => !featureFlags.off.has(key),
}));
vi.mock('@/hooks/useForesight', () => ({
  useForesight: () => ({ elementRef: { current: null } }),
}));

const SLUG = 'community-fund';

const review = {
  id: 'row-review',
  slug: 'a1b2c3d4',
  phaseId: 'review',
  name: 'Review',
  rules: { reviews: { submit: true } },
  startDate: '2026-03-01T12:00:00.000Z',
  endDate: '2026-03-20T12:00:00.000Z',
};

const page = (phaseSlug: string) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <AppCalendarLocaleProvider locale="en">
      <ProcessAdminPhasePage slug={SLUG} phaseSlug={phaseSlug} />
    </AppCalendarLocaleProvider>
  </NextIntlClientProvider>
);

const renderPage = (phaseSlug: string) => render(page(phaseSlug));

// A new form field scrolls itself into view, which jsdom has no layout for.
Element.prototype.scrollIntoView = () => {};

// jsdom has no layout, so a test says when the end of the list comes into view.
type ReportIntersection = (entries: { isIntersecting: boolean }[]) => void;
const scrollObservers = new Set<ReportIntersection>();
vi.stubGlobal(
  'IntersectionObserver',
  class {
    constructor(private report: ReportIntersection) {}
    observe() {
      scrollObservers.add(this.report);
    }
    disconnect() {
      scrollObservers.delete(this.report);
    }
  },
);
const reportListEnd = (isIntersecting: boolean) =>
  act(() => {
    for (const report of [...scrollObservers]) {
      report([{ isIntersecting }]);
    }
  });
/** The end stays in view, so every page is read. */
const scrollToListEnd = () => reportListEnd(true);
const scrollAwayFromListEnd = () => reportListEnd(false);

afterEach(() => {
  cleanup();
  featureFlags.off.clear();
  usePhaseDraftStore.setState({ drafts: {}, sent: {} });
  usePhaseListChangeStore.setState({ changed: {} });
  query.phases = [];
  query.invitees = {};
  query.accounts = {};
  query.listError = null;
  query.cacheWriteDelay = null;
  query.listReads = [];
  query.listInputs = [];
  query.countReads = [];
  query.pageSize = 50;
  query.nextPageFailed = false;
  query.writes = [];
  query.failing = [];
  server.unanswered = [];
  query.status = 'draft';
  query.currentStateId = null;
  query.config = undefined;
  query.phaseForm = undefined;
  query.phaseFormId = null;
  query.instanceFormSchema = undefined;
  query.templateId = undefined;
  query.error = null;
  query.pending = false;
  query.submittedCounts = [];
  query.isSubmittedCountUnknown = false;
  query.submittedCountRefresh = 'none';
  query.saves = [];
  query.searchResults = [];
  linkStatus.pending = false;
  query.decisions = [];
  query.decisionsLoading = null;
  query.decisionsError = null;
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const rename = (from: string, to: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Edit ${from}` }));
  const field = screen.getByRole('textbox', { name: 'Phase name' });
  fireEvent.change(field, { target: { value: to } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

const saveButton = () => screen.getByRole('button', { name: 'Save' });

/** The text of the elements describing a control; fails on an id with no element. */
const describedText = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => {
      const description = document.getElementById(id);
      expect(description).toBeTruthy();
      return description?.textContent ?? '';
    })
    .join(' ');

type Rerender = ReturnType<typeof renderPage>['rerender'];

const startSave = (rerender: Rerender) => {
  fireEvent.click(saveButton());
  query.pending = true;
  rerender(page('a1b2c3d4'));
};

/** Lands the latest save with the given name, or fails it when no name is given. */
const settle = async (rerender: Rerender, savedName?: string) => {
  query.pending = false;
  if (savedName !== undefined) {
    query.phases = [{ ...review, name: savedName }];
  }
  // As in the app: the saved data reaches the page before the save resolves.
  rerender(page('a1b2c3d4'));
  const latest = query.saves.at(-1);
  await act(async () =>
    savedName === undefined ? latest?.onFailure() : latest?.onSuccess(),
  );
  rerender(page('a1b2c3d4'));
};

const vote = {
  ...review,
  id: 'row-vote',
  slug: 'e5f6a7b8',
  phaseId: 'vote',
  name: 'Vote',
  rules: { voting: { submit: true } },
};

const openReview = { ...review, inviteOnly: false };
const openVote = { ...vote, inviteOnly: false };

const results = {
  ...review,
  id: 'row-results',
  slug: 'f0e1d2c3',
  phaseId: 'results',
  name: 'Results',
  rules: {},
  startDate: '2026-04-02T12:00:00.000Z',
  endDate: undefined,
};

const intake = {
  ...review,
  id: 'row-intake',
  slug: 'c9d8e7f6',
  phaseId: 'intake',
  name: 'Submissions',
  rules: { proposals: { submit: true } },
  startDate: '2026-02-01T12:00:00.000Z',
  endDate: '2026-02-20T12:00:00.000Z',
};

const develop = {
  ...review,
  id: 'row-develop',
  slug: 'b7a6c5d4',
  phaseId: 'develop',
  name: 'Development',
  rules: { proposals: { develop: true } },
  startDate: '2026-02-21T12:00:00.000Z',
  endDate: '2026-02-28T12:00:00.000Z',
};

const collect = {
  ...review,
  name: 'Submissions',
  rules: { proposals: { submit: true } },
};
const lateCollect = {
  ...collect,
  id: 'row-late-submit',
  slug: 'c9d8e7f6',
  phaseId: 'late-submit',
};

const form: FormJsonSchema = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      title: 'Proposal title',
      'x-format': 'short-text',
    },
    goal: { type: 'string', title: 'Goal', 'x-format': 'short-text' },
  },
  'x-field-order': ['title', 'goal'],
  required: ['title'],
};

const resultsOption = (name: RegExp) => screen.getByRole('radio', { name });

const clarityRubric = addCriterion(
  addCriterion(createEmptyReviewFormSchema(), 'clarity', 'scored', 'Clarity'),
  'impact',
  'yes_no',
  'Impact',
);

const withRecommendation = enableOverallRecommendation(
  clarityRubric,
  'Overall Recommendation',
);

const savedRubric = () =>
  reviewFormJsonSchemaSchema.parse(
    z
      .object({
        data: z.object({
          formSchemas: z.array(
            z.object({ type: z.string(), schema: z.unknown() }),
          ),
        }),
      })
      .parse(query.saves.at(-1)?.input)
      .data.formSchemas.find(({ type }) => type === 'review')?.schema,
  );

describe('ProcessAdminPhasePage', () => {
  it('shows the phase named in the URL with its kind and dates', () => {
    query.phases = [
      {
        ...review,
        slug: 'other',
        name: 'Submit',
        rules: { proposals: { submit: true } },
        endDate: '2026-02-27T12:00:00.000Z',
      },
      review,
    ];
    renderPage('a1b2c3d4');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Review',
    );
    expect(screen.getByText('Review phase')).toBeTruthy();
    expect(screen.getByText('Start and end dates')).toBeTruthy();
    expect(dateButton('Start and end dates').textContent).toMatch(
      /^Mar \d+ – \d+, 2026$/,
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === 'End of “Submit”: Feb 27.',
      ),
    ).toBeTruthy();
  });

  it('leaves the dates out when the phase has none', () => {
    query.phases = [{ ...review, startDate: undefined, endDate: undefined }];
    renderPage('a1b2c3d4');

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Review',
    );
    expect(screen.getByText('Pick a start and end date')).toBeTruthy();
    expect(screen.queryByText(/Mar/)).toBeNull();

    fireEvent.click(dateButton('Start and end dates'));
    expect(screen.getByText('Pick a start date')).toBeTruthy();
  });

  it('gives a results phase its own labels, its window and how the two days are used', () => {
    const results = {
      ...review,
      id: 'row-results',
      slug: 'f0e1d2c3',
      phaseId: 'results',
      name: 'Results',
      rules: {},
      startDate: '2026-04-02T12:00:00.000Z',
      endDate: undefined,
    };
    query.phases = [{ ...review, endDate: undefined }, results];
    renderPage('f0e1d2c3');

    expect(screen.getByText('Results phase')).toBeTruthy();
    expect(screen.getByText('When results are shared')).toBeTruthy();
    expect(dateButton('When results are shared').textContent).toMatch(
      /^Apr \d+, 2026 – pick an end date$/,
    );
    expect(
      dateButton('When results are shared').getAttribute('aria-describedby'),
    ).toBe(
      screen.getByText(
        'Results are shared on the first day. The process closes at the end of the last day.',
      ).id,
    );
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === 'SPAN' &&
          element.textContent === '“Review” has no end date yet.',
      ),
    ).toBeTruthy();
  });

  it('shows a results phase its display choice and saves the one picked', () => {
    query.phases = [review, results];
    renderPage('f0e1d2c3');

    expect(
      resultsOption(/^Full submissions/).getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(resultsOption(/^Titles of chosen submissions/));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: { rulesPatch: { results: { display: 'titles' } } },
      },
    ]);
  });

  it('is clean again once the saved results display is picked back', () => {
    query.phases = [review, results];
    renderPage('f0e1d2c3');

    fireEvent.click(resultsOption(/^Titles of chosen submissions/));
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);

    fireEvent.click(resultsOption(/^Full submissions/));
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('locks the results display of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'later';
    query.phases = [review, results, { ...vote, phaseId: 'later' }];
    renderPage('f0e1d2c3');

    const titles = resultsOption(/^Titles of chosen submissions/);
    expect(titles.getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(titles);

    expect(titles.getAttribute('aria-checked')).toBe('false');
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
    expect(query.saves).toEqual([]);
  });

  it('shows a saved results display as picked', () => {
    query.phases = [
      review,
      { ...results, rules: { results: { display: 'titles' } } },
    ];
    renderPage('f0e1d2c3');

    expect(
      resultsOption(/^Titles of chosen submissions/).getAttribute(
        'aria-checked',
      ),
    ).toBe('true');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('shows the setup of other phases as still to come', () => {
    query.phases = [
      review,
      { ...vote, name: 'Refine', rules: { proposals: { develop: true } } },
    ];
    renderPage('e5f6a7b8');

    expect(screen.getByText('Not ready to set up yet')).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toEqual([]);
  });

  describe('voting setup', () => {
    const votingOption = (name: RegExp) => screen.getByRole('radio', { name });
    const votesField = () =>
      screen.getByRole('textbox', { name: 'Votes per person' });
    const budgetField = () =>
      screen.findByRole('textbox', { name: 'Budget to spend' });
    const isSaveBlocked = () => saveButton().matches('[aria-disabled="true"]');
    const pricedForm: FormJsonSchema = {
      ...form,
      properties: {
        ...form.properties,
        budget: { type: 'object', 'x-format': 'money' },
      },
    };

    it('reads a phase with no voting settings as simple voting with no limit', () => {
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      expect(screen.getByText('How voting works')).toBeTruthy();
      expect(
        screen.getByRole('radiogroup', { name: 'How voting works' }),
      ).toBeTruthy();
      expect(votingOption(/^Simple voting/).getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(votesField()).toHaveProperty('value', '');
    });

    it('saves the votes per person typed for simple voting', () => {
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      fireEvent.change(votesField(), { target: { value: '3' } });
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-vote',
          data: {
            rulesPatch: { voting: { maxVotesPerMember: 3 } },
          },
        },
      ]);
    });

    it('blocks the save and says why under the votes per person once Save is pressed while they are not a whole number', () => {
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      fireEvent.change(votesField(), { target: { value: '2.5' } });
      expect(isSaveBlocked()).toBe(false);
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(saveButton());

      expect(query.saves).toEqual([]);
      expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
        id: 'phase-save-blocked',
      });
      expect(document.activeElement).toBe(votesField());
      expect(votesField().getAttribute('aria-invalid')).toBe('true');
      expect(describedText(votesField())).toContain(
        'Enter a whole number of at least 1, or leave it blank.',
      );
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps the budget quiet when knapsack is picked after a blocked save, until the next save', async () => {
      query.phaseForm = pricedForm;
      query.phases = [collect, vote];
      renderPage('e5f6a7b8');

      fireEvent.change(votesField(), { target: { value: '2.5' } });
      fireEvent.click(saveButton());
      expect(votesField().getAttribute('aria-invalid')).toBe('true');

      fireEvent.click(votingOption(/^Budget voting/));
      const budget = await budgetField();

      expect(budget.getAttribute('aria-invalid')).toBeNull();
      expect(screen.queryByText('Enter a budget greater than 0.')).toBeNull();

      fireEvent.click(saveButton());

      expect(query.saves).toEqual([]);
      expect((await budgetField()).getAttribute('aria-invalid')).toBe('true');
      expect(describedText(await budgetField())).toContain(
        'Enter a budget greater than 0.',
      );
    });

    it('saves knapsack with its budget and drops the votes per person', async () => {
      query.phaseForm = pricedForm;
      query.phases = [
        collect,
        { ...vote, rules: { voting: { submit: true, maxVotesPerMember: 2 } } },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Budget voting/));
      fireEvent.blur(await budgetField());
      expect(screen.queryByRole('alert')).toBeNull();

      fireEvent.click(saveButton());
      expect(query.saves).toEqual([]);
      expect(document.activeElement).toBe(await budgetField());
      expect(describedText(await budgetField())).toContain(
        'Enter a budget greater than 0.',
      );

      fireEvent.change(await budgetField(), { target: { value: '250000' } });
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-vote',
          data: {
            rulesPatch: {
              voting: {
                maxVotesPerMember: null,
                voterBudget: 250000,
                voterCostField: 'budget',
              },
            },
          },
        },
      ]);
    });

    it('shows the budget in the currency of the budget field', async () => {
      query.phaseForm = pricedForm;
      query.phases = [
        collect,
        {
          ...vote,
          rules: { voting: { submit: true, voterBudget: 500 } },
        },
      ];
      renderPage('e5f6a7b8');

      expect(votingOption(/^Budget voting/).getAttribute('aria-checked')).toBe(
        'true',
      );
      expect(await budgetField()).toHaveProperty('value', '500');
      expect(screen.getByText('$')).toBeTruthy();
      expect(
        screen.queryByText(/No proposal form up to this phase/),
      ).toBeNull();
    });

    it('warns that a budget cannot be saved when no form has a budget field', async () => {
      query.phaseForm = form;
      query.phases = [collect, vote];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Budget voting/));

      expect((await screen.findByRole('alert')).textContent).toMatch(
        /^No proposal form up to this phase/,
      );
      expect((await budgetField()).getAttribute('aria-invalid')).toBe('true');
    });

    it('keeps one element per id when the no-budget-field notice follows a blocked save', async () => {
      query.phaseForm = form;
      query.phases = [collect, vote];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Budget voting/));
      fireEvent.click(saveButton());
      fireEvent.change(await budgetField(), { target: { value: '500' } });

      expect((await screen.findByRole('alert')).textContent).toMatch(
        /^No proposal form up to this phase/,
      );
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
      expect(ids.length).toBe(new Set(ids).size);
      expect(describedText(await budgetField())).toMatch(
        /No proposal form up to this phase/,
      );
    });

    it('prices the budget from the decision’s own template when no phase form has the field', async () => {
      query.phaseForm = form;
      query.instanceFormSchema = pricedForm;
      query.phases = [
        collect,
        { ...vote, rules: { voting: { submit: true, voterBudget: 500 } } },
      ];
      renderPage('e5f6a7b8');

      await budgetField();
      expect(screen.getByText('$')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('keeps knapsack when the budget is cleared', async () => {
      query.phaseForm = pricedForm;
      query.phases = [
        collect,
        { ...vote, rules: { voting: { submit: true, voterBudget: 500 } } },
      ];
      renderPage('e5f6a7b8');

      fireEvent.change(await budgetField(), { target: { value: '' } });

      expect(votingOption(/^Budget voting/).getAttribute('aria-checked')).toBe(
        'true',
      );
      fireEvent.click(saveButton());
      expect(query.saves).toEqual([]);
      expect(describedText(await budgetField())).toContain(
        'Enter a budget greater than 0.',
      );
    });

    it('is clean again once the saved method is picked back', async () => {
      query.phases = [
        review,
        { ...vote, rules: { voting: { submit: true, maxVotesPerMember: 2 } } },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Budget voting/));
      await budgetField();
      fireEvent.click(votingOption(/^Simple voting/));

      expect(votesField()).toHaveProperty('value', '2');
      expect(screen.queryByText('Finish the voting settings')).toBeNull();
      expect(isSaveBlocked()).toBe(true);
    });

    it('drops an unsaved method change once voting starts', () => {
      query.status = 'published';
      query.currentStateId = 'review';
      query.phases = [review, vote];
      const { rerender } = renderPage('e5f6a7b8');

      fireEvent.change(votesField(), { target: { value: '3' } });
      expect(screen.getByText('Unsaved changes')).toBeTruthy();

      query.currentStateId = 'vote';
      rerender(page('e5f6a7b8'));

      expect(votesField()).toHaveProperty('value', '');
      expect(screen.queryByText('Unsaved changes')).toBeNull();
    });

    it('shows the budget of a phase the live process has left as disabled', async () => {
      query.phaseForm = pricedForm;
      query.status = 'published';
      query.currentStateId = 'results';
      query.phases = [
        collect,
        { ...vote, rules: { voting: { submit: true, voterBudget: 500 } } },
        results,
      ];
      renderPage('e5f6a7b8');

      expect(await budgetField()).toHaveProperty('disabled', true);
    });

    const submissionsForm: FormJsonSchema = {
      ...pricedForm,
      'x-field-order': [...(form['x-field-order'] ?? []), 'budget'],
    };
    const knapsackVote = {
      ...vote,
      rules: { voting: { submit: true, voterBudget: 500 } },
    };
    const deleteBudget = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Amount/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete Amount' }));
      return screen.queryByRole('alertdialog', {
        name: 'The Amount field is in use',
      });
    };
    const hasBudgetCard = () =>
      screen.queryByRole('button', { name: /^Amount/ }) !== null;

    it('explains, and keeps the budget field, while a later vote spends from it', async () => {
      query.phaseForm = submissionsForm;
      query.phases = [collect, knapsackVote];
      renderPage('a1b2c3d4');

      const dialog = deleteBudget();

      expect(dialog?.textContent).toContain(
        'Voters in the Vote phase spend their budget against this field.',
      );
      expect(dialog?.querySelector('strong bdi')?.textContent).toBe('Vote');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(hasBudgetCard()).toBe(true);
    });

    it.each([
      ['the later vote is simple voting', () => [collect, vote]],
      ['only an earlier vote spends from it', () => [knapsackVote, collect]],
      [
        'the later vote spends from another field',
        () => [
          collect,
          {
            ...vote,
            rules: {
              voting: { submit: true, voterBudget: 10, voterCostField: 'dots' },
            },
          },
        ],
      ],
    ])('lets the budget field go while %s', (_, phases) => {
      query.phaseForm = submissionsForm;
      query.phases = phases();
      renderPage('a1b2c3d4');

      expect(deleteBudget()).toBeNull();
      expect(hasBudgetCard()).toBe(false);
    });

    it('names an untitled voting phase when it explains', () => {
      query.phaseForm = submissionsForm;
      query.phases = [collect, { ...knapsackVote, name: '' }];
      renderPage('a1b2c3d4');

      expect(deleteBudget()?.querySelector('strong bdi')?.textContent).toBe(
        'Untitled phase',
      );
    });

    it('blocks the save and says why when the draft drops a budget field that a later vote starts to spend from', () => {
      query.phaseForm = submissionsForm;
      query.phases = [collect, vote];
      const { rerender } = renderPage('a1b2c3d4');
      expect(deleteBudget()).toBeNull();
      expect(saveButton().getAttribute('aria-disabled')).not.toBe('true');

      query.phases = [collect, knapsackVote];
      rerender(page('a1b2c3d4'));
      expect(screen.queryByText(/^Add the Amount field back:/)).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: /^Participants/ }));

      fireEvent.click(saveButton());

      expect(query.saves).toEqual([]);
      expect(
        screen
          .getByRole('tab', { name: /^Participants/ })
          .getAttribute('aria-selected'),
      ).toBe('false');
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Add a field' }),
      );
      const message = vi.mocked(toast.error).mock.calls[0]?.[0];
      expect(vi.mocked(toast.error).mock.calls[0]?.[1]).toEqual({
        id: 'phase-save-blocked',
      });
      expect(render(<p>{message}</p>).container.textContent).toBe(
        'Add the Amount field back: voters in the Vote phase spend against it',
      );
    });

    it('names both reasons in one toast when field errors and a dropped budget field block the same save', () => {
      query.phaseForm = submissionsForm;
      query.phases = [collect, vote];
      const { rerender } = renderPage('a1b2c3d4');
      expect(deleteBudget()).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));

      query.phases = [collect, knapsackVote];
      rerender(page('a1b2c3d4'));

      fireEvent.click(saveButton());

      expect(query.saves).toEqual([]);
      expect(toast.error).toHaveBeenCalledTimes(1);
      expect(document.activeElement?.getAttribute('aria-invalid')).toBe('true');
      expect(screen.getAllByRole('textbox', { name: /Field name/ })).toContain(
        document.activeElement,
      );
      const [message, options] = vi.mocked(toast.error).mock.calls[0] ?? [];
      expect(message).toBe('1 field needs attention');
      expect(options?.id).toBe('phase-save-blocked');
      expect(render(<p>{options?.description}</p>).container.textContent).toBe(
        'Add the Amount field back: voters in the Vote phase spend against it',
      );
    });

    it('saves a ranked ballot when stack rank is picked', () => {
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      const rank = votingOption(/^Ranked voting/);
      expect(rank.getAttribute('aria-disabled')).toBeNull();
      expect(
        screen.getByText(
          'Voters order the submissions from most to least preferred.',
        ),
      ).toBeTruthy();

      fireEvent.click(rank);
      expect(rank.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-vote',
          data: { rulesPatch: { voting: { ranked: true } } },
        },
      ]);
    });

    it('saves an unranked ballot when simple voting replaces a saved stack rank', () => {
      query.phases = [
        review,
        { ...vote, rules: { voting: { submit: true, ranked: true } } },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Simple voting/));
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-vote',
          data: { rulesPatch: { voting: { ranked: null } } },
        },
      ]);
    });

    it('leaves stack rank out when the rank-choice flag is off', () => {
      featureFlags.off.add('rank-choice');
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      expect(votingOption(/^Simple voting/)).toBeTruthy();
      expect(votingOption(/^Budget voting/)).toBeTruthy();
      expect(
        screen.queryByRole('radio', { name: /^Ranked voting/ }),
      ).toBeNull();
    });

    it('keeps stack rank for a phase saved as ranked when the rank-choice flag is off', () => {
      featureFlags.off.add('rank-choice');
      query.phases = [
        review,
        { ...vote, rules: { voting: { submit: true, ranked: true } } },
      ];
      renderPage('e5f6a7b8');

      expect(votingOption(/^Ranked voting/).getAttribute('aria-checked')).toBe(
        'true',
      );

      fireEvent.click(votingOption(/^Simple voting/));

      expect(
        votingOption(/^Ranked voting/).getAttribute('aria-disabled'),
      ).toBeNull();
    });

    it('lets a saved stack rank be picked back after another method', () => {
      query.phases = [
        review,
        { ...vote, rules: { voting: { submit: true, ranked: true } } },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(votingOption(/^Simple voting/));
      const rank = votingOption(/^Ranked voting/);
      fireEvent.click(rank);

      expect(rank.getAttribute('aria-checked')).toBe('true');
      expect(screen.queryByText('Finish the voting settings')).toBeNull();
    });

    it('locks how voting works while the vote is under way', () => {
      query.status = 'published';
      query.currentStateId = 'vote';
      query.phases = [review, vote];
      renderPage('e5f6a7b8');

      const note = screen.getByText(
        "Voting is under way, so how it works can't change.",
      );
      const group = screen.getByRole('radiogroup', {
        name: 'How voting works',
      });
      expect(group.getAttribute('aria-readonly')).toBe('true');
      expect(group.getAttribute('aria-describedby')).toBe(note.id);
      expect(votesField()).toHaveProperty('readOnly', true);
      expect(
        votesField().getAttribute('aria-describedby')?.split(' '),
      ).toContain(note.id);

      fireEvent.click(votingOption(/^Budget voting/));

      expect(votingOption(/^Simple voting/).getAttribute('aria-checked')).toBe(
        'true',
      );
    });
  });

  it('says nothing about an earlier phase on the first one', () => {
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Start and end dates')).toBeTruthy();
    expect(screen.queryByText(/^End of/)).toBeNull();
  });

  it('links back to the process admin page', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(
      screen.getByRole('link', { name: 'Back' }).getAttribute('href'),
    ).toBe(`/en/decisions/${SLUG}`);
  });

  it('names the process beside the way back, as text and not a heading', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Community Fund')).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Community Fund' }),
    ).toBeNull();
  });

  it('comes back where the admin left the phase on Back, and at the top by link', () => {
    query.phases = [review];
    const phasePath = `/en/decisions/${SLUG}/phase/a1b2c3d4`;
    const scrollArea = () => {
      const area = screen.getByRole('main').parentElement;
      if (!area) {
        throw new Error('The phase page has no scroll area');
      }
      return area;
    };
    window.history.pushState(null, '', phasePath);
    const first = renderPage('a1b2c3d4');
    scrollArea().scrollTop = 480;
    fireEvent.scroll(scrollArea());
    first.unmount();
    window.history.pushState(null, '', `/en/decisions/${SLUG}`);

    window.history.pushState(null, '', phasePath);
    const byLink = renderPage('a1b2c3d4');
    expect(scrollArea().scrollTop).toBe(0);
    scrollArea().scrollTop = 480;
    fireEvent.scroll(scrollArea());
    byLink.unmount();

    window.history.replaceState(null, '', phasePath);
    window.dispatchEvent(new PopStateEvent('popstate'));
    renderPage('a1b2c3d4');
    expect(scrollArea().scrollTop).toBe(480);
  });

  it('locks the editor while the way back is loading', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    expect(screen.getByRole('main').hasAttribute('inert')).toBe(false);

    linkStatus.pending = true;
    rerender(page('a1b2c3d4'));

    expect(screen.getByRole('main').hasAttribute('inert')).toBe(true);
  });

  it('names the tab after the phase and the decision, kept current on refetch', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    expect(document.title).toBe(
      `\u2068Review\u2069 · \u2068Community Fund\u2069 | ${APP_NAME}`,
    );

    query.phases = [{ ...review, name: 'Shortlist' }];
    rerender(page('a1b2c3d4'));

    expect(document.title).toBe(
      `\u2068Shortlist\u2069 · \u2068Community Fund\u2069 | ${APP_NAME}`,
    );
  });

  it('says the phase no longer exists when a refetch has removed it', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    expect(screen.getByRole('status').textContent).toBe('');

    query.phases = [{ ...review, slug: 'other', name: 'Submit' }];
    rerender(page('a1b2c3d4'));

    expect(screen.getByRole('status').textContent).toBe(
      'This phase no longer exists',
    );
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.queryByText('Submit')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
    expect(screen.getByText('Community Fund')).toBeTruthy();
  });

  it('says the phase failed to load and keeps the way back', () => {
    query.error = new Error('load failed');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPage('a1b2c3d4');

    expect(screen.getByText("Couldn't load this phase")).toBeTruthy();
    expect(screen.queryByText("Couldn't load the overview")).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
    expect(screen.queryByText('Community Fund')).toBeNull();
  });

  it('caps the phase name at 40 characters and counts from 30', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Review' }));
    const field = screen.getByRole('textbox', { name: 'Phase name' });
    expect(field.getAttribute('maxlength')).toBe('40');

    fireEvent.change(field, { target: { value: 'a'.repeat(29) } });
    expect(screen.queryByText('29/40')).toBeNull();

    fireEvent.change(field, { target: { value: 'a'.repeat(30) } });
    expect(screen.getByText('30/40')).toBeTruthy();
  });

  it('saves a renamed phase from the header, then settles and returns to the overview', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    const save = screen.getByRole('button', { name: 'Save' });
    expect(save.matches('[aria-disabled="true"]')).toBe(true);

    rename('Review', 'Shortlisting');
    expect(heading()).toBe('Shortlisting');
    expect(save.matches('[aria-disabled="true"]')).toBe(false);

    fireEvent.click(save);
    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlisting' },
    ]);
    expect(navigation.push).not.toHaveBeenCalled();

    await settle(rerender, 'Shortlisting');

    expect(heading()).toBe('Shortlisting');
    expect(save.matches('[aria-disabled="true"]')).toBe(true);
    expect(navigation.push).toHaveBeenCalledWith(
      expect.stringMatching(/\/decisions\/community-fund$/),
    );
  });

  describe('a phase saved without dates', () => {
    const submit = {
      ...review,
      id: 'row-submit',
      slug: 'submit',
      phaseId: 'submit',
      name: 'Submit',
      rules: { proposals: { submit: true } },
      startDate: '2026-02-01T12:00:00.000Z',
      endDate: '2026-02-27T12:00:00.000Z',
    };
    const undated = { ...review, startDate: undefined, endDate: undefined };

    const saveUndated = async () => {
      query.phases = [submit, undated];
      const { rerender } = renderPage('a1b2c3d4');
      rename('Review', 'Shortlisting');
      fireEvent.click(saveButton());
      query.phases = [submit, { ...undated, name: 'Shortlisting' }];
      rerender(page('a1b2c3d4'));
      await act(async () => query.saves.at(-1)?.onSuccess());
      rerender(page('a1b2c3d4'));
      return rerender;
    };
    const datesDialog = () =>
      screen.getByRole('alertdialog', { name: 'This phase still needs dates' });

    it('asks for dates once the save lands, instead of leaving', async () => {
      await saveUndated();

      expect(datesDialog().textContent).toContain(
        'Your changes are saved. Add dates to finish setting up this phase.',
      );
      expect(navigation.push).not.toHaveBeenCalled();
    });

    it('leaves for the overview on Finish later', async () => {
      await saveUndated();

      fireEvent.click(screen.getByRole('button', { name: 'Finish later' }));

      expect(navigation.push).toHaveBeenCalledWith(
        expect.stringMatching(/\/decisions\/community-fund$/),
      );
    });

    it('opens the date picker on Add dates and saves the picked dates at once', async () => {
      const rerender = await saveUndated();

      fireEvent.click(screen.getByRole('button', { name: 'Add dates' }));

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(
        screen.getByRole('dialog', { name: 'Start and end dates' }),
      ).toBeTruthy();
      expect(navigation.push).not.toHaveBeenCalled();

      fireEvent.click(day('2026-03-04'));
      fireEvent.click(day('2026-03-12'));

      expect(query.saves.at(-1)?.input).toEqual({
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-04T00:00:00.000Z',
          endDate: '2026-03-12T23:59:59.999Z',
        },
      });
      expect(navigation.push).not.toHaveBeenCalled();

      query.phases = [
        submit,
        {
          ...undated,
          name: 'Shortlisting',
          startDate: '2026-03-04T00:00:00.000Z',
          endDate: '2026-03-12T23:59:59.999Z',
        },
      ];
      rerender(page('a1b2c3d4'));
      await act(async () => query.saves.at(-1)?.onSuccess());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(navigation.push).toHaveBeenCalledWith(
        expect.stringMatching(/\/decisions\/community-fund$/),
      );
    });
  });

  it('locks the editor while a save runs and frees it when the save fails', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');
    const main = () => screen.getByRole('main');

    expect(main().hasAttribute('inert')).toBe(false);

    rename('Review', 'Shortlisting');
    startSave(rerender);

    expect(main().hasAttribute('inert')).toBe(true);
    expect(screen.getByText('Saving…')).toBeTruthy();

    act(() => query.saveHook.onError?.(new Error('save failed')));
    await settle(rerender);

    expect(main().hasAttribute('inert')).toBe(false);
    expect(screen.queryByText('Saving…')).toBeNull();
    expect(heading()).toBe('Shortlisting');
  });

  it('lets browser Back win over a save that lands while the earlier page loads', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');
    const phasePath = window.location.pathname;

    rename('Review', 'Shortlisting');
    startSave(rerender);
    window.history.pushState(null, '', '/decisions/elsewhere');
    try {
      await settle(rerender, 'Shortlisting');
    } finally {
      window.history.replaceState(null, '', phasePath);
    }

    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('stays on the phase after a save the admin left before it landed', async () => {
    query.phases = [review];
    const { rerender, unmount } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    const pending = query.saves.at(-1);
    unmount();
    await act(async () => pending?.onSuccess());

    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('keeps a rename made while an earlier save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Final shortlist');
    await settle(rerender, 'Shortlisting');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Final shortlist');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('keeps the rename and says so when the save fails', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    act(() => query.saveHook.onError?.(new Error('save failed')));
    await settle(rerender);

    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(logger.error).toHaveBeenCalled();
    expect(heading()).toBe('Shortlisting');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('keeps a rename made while a failing save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Final shortlist');
    await settle(rerender);

    expect(heading()).toBe('Final shortlist');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('drops a rename that is undone, so a later rename elsewhere shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    rename('Shortlisting', 'Review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);

    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('drops an unsaved rename once someone else saves it, so their next rename shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    await settle(rerender, 'Shortlisting');
    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('keeps a rename undone while its save was in flight', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Review');
    await settle(rerender, 'Shortlisting');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('drops a rename undone during a save that fails, so a later rename elsewhere shows', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    rename('Shortlisting', 'Review');
    await settle(rerender);
    await settle(rerender, 'Panel review');

    expect(heading()).toBe('Panel review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('keeps an old name typed during a failing save after a rename elsewhere', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    rename('Shortlisting', 'Review');
    await settle(rerender);

    expect(heading()).toBe('Review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('drops a name typed during a failing save once it matches a rename elsewhere', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    rename('Shortlisting', 'Panel review');
    await settle(rerender);
    await settle(rerender, 'Final review');

    expect(heading()).toBe('Final review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('drops a saved rename once a newer rename elsewhere lands during the save', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    query.phases = [{ ...review, name: 'Panel review' }];
    rerender(page('a1b2c3d4'));
    await settle(rerender, 'Panel review');
    await act(async () => query.saves[0]?.onSuccess());

    expect(heading()).toBe('Panel review');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('shows the saved name once an unsaved rename gets locked', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    expect(heading()).toBe('Shortlisting');

    query.currentStateId = 'vote';
    rerender(page('a1b2c3d4'));

    expect(heading()).toBe('Review');
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });

  it('drops an unsaved rename once the phase locks, so it cannot return on unlock', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    query.currentStateId = 'vote';
    rerender(page('a1b2c3d4'));
    query.currentStateId = 'review';
    query.phases = [{ ...review, name: 'Panel review' }, vote];
    rerender(page('a1b2c3d4'));

    expect(heading()).toBe('Panel review');
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });

  it('locks the name of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
    expect(screen.queryByRole('button', { name: 'Edit Review' })).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });

  it('locks every phase when the live current phase matches none', () => {
    query.status = 'published';
    query.currentStateId = 'gone';
    query.phases = [review, vote];
    renderPage('e5f6a7b8');

    expect(screen.queryByRole('button', { name: 'Edit Vote' })).toBeNull();
  });

  it.each([
    ['the current phase of a live process', 'published', 'review', 'a1b2c3d4'],
    ['a later phase of a live process', 'published', 'review', 'e5f6a7b8'],
    ['a live process with no current phase', 'published', null, 'a1b2c3d4'],
    ['an earlier phase of a draft', 'draft', 'vote', 'a1b2c3d4'],
  ])('keeps %s editable', (_, status, currentStateId, phaseSlug) => {
    query.status = status;
    query.currentStateId = currentStateId;
    query.phases = [review, vote];
    renderPage(phaseSlug);

    expect(
      screen.getByRole('button', { name: /^Edit (Review|Vote)$/ }),
    ).toBeTruthy();
  });

  it('saves through Update on a live process', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlisting' },
    ]);
  });

  it('cannot rename a phase that has no row yet', () => {
    query.phases = [{ ...review, id: null }];
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
    expect(screen.queryByRole('button', { name: 'Edit Review' })).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Save' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });

  it('says a phase has unsaved changes, and that it is saving', async () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');
    const note = () => document.querySelector('[aria-live="polite"]');

    expect(note()?.textContent).toBe('');

    rename('Review', 'Shortlisting');
    expect(note()?.textContent).toBe('Unsaved changes');

    startSave(rerender);
    expect(note()?.textContent).toBe('Saving…');

    await settle(rerender, 'Shortlisting');
    expect(note()?.textContent).toBe('');
  });

  it('blocks a save while an edited review form has a field with no name, and says how many fields need attention', () => {
    query.phases = [review];
    const unnamed = addCriterion(
      createEmptyReviewFormSchema(),
      'clarity',
      'yes_no',
      '',
    );
    usePhaseDraftStore.setState({
      drafts: { [`${SLUG}:row-review`]: { rubric: unnamed } },
    });
    renderPage('a1b2c3d4');
    const note = () => document.querySelector('[aria-live="polite"]');

    expect(note()?.textContent).toBe('Unsaved changes');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
    expect(screen.queryByText('Criterion label is required')).toBeNull();
    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Field name' }),
    );
    expect(screen.getByText('Criterion label is required')).toBeTruthy();

    cleanup();
    usePhaseDraftStore.setState({
      drafts: {
        [`${SLUG}:row-review`]: {
          rubric: updateCriterionLabel(unnamed, 'clarity', 'Clarity'),
        },
      },
    });
    renderPage('a1b2c3d4');

    expect(note()?.textContent).toBe('Unsaved changes');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('asks before Back throws away unsaved changes', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Discard your changes?',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(heading()).toBe('Shortlisting');
    expect(navigation.push).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(navigation.push).toHaveBeenCalledWith(
      expect.stringMatching(/\/decisions\/community-fund$/),
    );
  });

  it('lets Back open in a new tab without asking', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }), {
      metaKey: true,
    });

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(heading()).toBe('Shortlisting');
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('keeps unsaved changes when the page is left another way, such as browser Back', () => {
    query.phases = [review];
    const { unmount } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    unmount();
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Shortlisting');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('forgets the changes it was told to discard', () => {
    query.phases = [review];
    const { unmount } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    unmount();
    renderPage('a1b2c3d4');

    expect(heading()).toBe('Review');
  });

  it('goes Back without asking when nothing is unsaved', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('goes Back without asking while the only changes are being saved', () => {
    query.phases = [review];
    const { rerender } = renderPage('a1b2c3d4');

    rename('Review', 'Shortlisting');
    startSave(rerender);
    fireEvent.click(screen.getByRole('link', { name: 'Back' }));

    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['UTC', 'America/Los_Angeles', 'Pacific/Kiritimati'])(
    'saves a picked window from the start of its first day to the end of its last, in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(dateButton('Start and end dates'));
      fireEvent.click(day('2026-03-04'));
      fireEvent.click(day('2026-03-12'));
      fireEvent.click(saveButton());

      expect(query.saves.map((call) => call.input)).toEqual([
        {
          phaseId: 'row-review',
          data: {
            startDate: '2026-03-04T00:00:00.000Z',
            endDate: '2026-03-12T23:59:59.999Z',
          },
        },
      ]);
    },
  );

  it.each(['America/Los_Angeles', 'Pacific/Kiritimati'])(
    'keeps the previous phase’s last day out of reach, in %s',
    (zone) => {
      vi.stubEnv('TZ', zone);
      query.phases = [
        {
          ...review,
          startDate: '2026-04-01T00:00:00.000Z',
          endDate: '2026-04-20T23:59:59.999Z',
        },
        { ...vote, startDate: undefined, endDate: undefined },
      ];
      renderPage('e5f6a7b8');

      fireEvent.click(dateButton('Start and end dates'));

      expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
      expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
    },
  );

  it('names the date picker after its card', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));

    expect(
      screen.getByRole('dialog', { name: 'Start and end dates' }),
    ).toBeTruthy();
  });

  it('takes the window in either click order', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-12'));
    fireEvent.click(day('2026-03-04'));

    expect(dateButton('Start and end dates').textContent).toBe(
      'Mar 4 – 12, 2026',
    );
  });

  it('keeps a start picked without an end and asks for the end', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-04'));
    expect(dateButton('Start and end dates').textContent).toBe(
      'Mar 4, 2026 – pick an end date',
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(dateButton('Start and end dates').textContent).toBe(
      'Mar 4, 2026 – pick an end date',
    );

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-12'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-04T00:00:00.000Z',
          endDate: '2026-03-12T23:59:59.999Z',
        },
      },
    ]);
  });

  it('makes the kept start the end when the next pick is earlier', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-12'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-04'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-04T00:00:00.000Z',
          endDate: '2026-03-12T23:59:59.999Z',
        },
      },
    ]);
  });

  it('asks for an end date instead of saving a window without one', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-04'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByText('Add an end date')).toBeNull();
    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    const error = screen.getByText('Add an end date');
    expect(error.getAttribute('role')).toBe('alert');
    expect(
      dateButton('Start and end dates')
        .getAttribute('aria-describedby')
        ?.split(' '),
    ).toContain(error.id);
    expect(dateButton('Start and end dates').getAttribute('aria-invalid')).toBe(
      'true',
    );

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-12'));

    expect(screen.queryByText('Add an end date')).toBeNull();
  });

  it('asks for the end date and shows the field errors when both block the same save', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-04'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    expect(screen.getByText('Add an end date')).toBeTruthy();
    expect(screen.getByText('Field label is required')).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
  });

  it('keeps earlier windows out of reach and opens on the day after them', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Start and end dates'));

    expect(day('2026-04-10').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
    expect(screen.getAllByRole('grid')[0]?.getAttribute('aria-label')).toBe(
      'April 2026',
    );
  });

  it('keeps every day up to the previous phase’s end out of reach', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-10T00:00:00.000Z',
        endDate: '2026-04-15T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Start and end dates'));

    expect(day('2026-04-05').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-15').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-16').hasAttribute('disabled')).toBe(false);
  });

  it('bounds the window at the latest end among all earlier phases', () => {
    query.phases = [
      {
        ...review,
        id: 'row-collect',
        slug: '0a1b2c3d',
        phaseId: 'collect',
        name: 'Collect',
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      {
        ...review,
        startDate: '2026-04-05T00:00:00.000Z',
        endDate: '2026-04-10T00:00:00.000Z',
      },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Start and end dates'));

    expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);
  });

  it('bounds the window at the start of an earlier phase that has no end', () => {
    query.phases = [
      { ...review, startDate: '2026-04-12T00:00:00.000Z', endDate: undefined },
      { ...vote, startDate: undefined, endDate: undefined },
    ];
    renderPage('e5f6a7b8');

    fireEvent.click(dateButton('Start and end dates'));

    expect(day('2026-04-12').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-13').hasAttribute('disabled')).toBe(false);
  });

  it('bounds a results window at the previous phase’s end, and takes the picked days again', () => {
    query.phases = [
      {
        ...review,
        startDate: '2026-04-01T00:00:00.000Z',
        endDate: '2026-04-20T00:00:00.000Z',
      },
      {
        ...review,
        id: 'row-results',
        slug: 'f0e1d2c3',
        phaseId: 'results',
        name: 'Results',
        rules: {},
        startDate: '2026-04-25T00:00:00.000Z',
        endDate: '2026-04-30T23:59:59.999Z',
      },
    ];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('When results are shared'));
    expect(day('2026-04-20').hasAttribute('disabled')).toBe(true);
    expect(day('2026-04-21').hasAttribute('disabled')).toBe(false);

    fireEvent.click(day('2026-04-25'));
    fireEvent.click(day('2026-04-30'));
    expect(screen.queryByRole('grid')).toBeNull();
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('leaves every day open on the first phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));

    expect(day('2026-03-01').hasAttribute('disabled')).toBe(false);
  });

  it('stores both ends as whole days when only the end changes', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-25'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          startDate: '2026-03-01T00:00:00.000Z',
          endDate: '2026-03-25T23:59:59.999Z',
        },
      },
    ]);
  });

  it.each([
    ['in order', '2026-03-01', '2026-03-20'],
    ['in reverse order', '2026-03-20', '2026-03-01'],
  ])(
    'keeps the stored times when the same days are picked again %s',
    (_order, first, second) => {
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(dateButton('Start and end dates'));
      fireEvent.click(day(first));
      fireEvent.click(day(second));

      expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
    },
  );

  it('restores the stored times when an edited window is set back to the saved days', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-12'));
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);

    fireEvent.click(dateButton('Start and end dates'));
    fireEvent.click(day('2026-03-01'));
    fireEvent.click(day('2026-03-20'));

    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('gives a results phase saved with only its sharing day a closing day', () => {
    query.phases = [
      {
        ...review,
        id: 'row-results',
        slug: 'f0e1d2c3',
        phaseId: 'results',
        name: 'Results',
        rules: {},
        startDate: '2026-04-02T12:00:00.000Z',
        endDate: undefined,
      },
    ];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('When results are shared'));
    expect(day('2026-04-02').closest('td')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    fireEvent.click(day('2026-04-30'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: {
          startDate: '2026-04-02T00:00:00.000Z',
          endDate: '2026-04-30T23:59:59.999Z',
        },
      },
    ]);
  });

  it('sets a results phase’s sharing day and closing day', () => {
    const results = {
      ...review,
      id: 'row-results',
      slug: 'f0e1d2c3',
      phaseId: 'results',
      name: 'Results',
      rules: {},
      startDate: '2026-04-02T12:00:00.000Z',
      endDate: undefined,
    };
    query.phases = [results];
    renderPage('f0e1d2c3');

    fireEvent.click(dateButton('When results are shared'));
    fireEvent.click(day('2026-04-09'));
    fireEvent.click(dateButton('When results are shared'));
    fireEvent.click(day('2026-04-09'));
    fireEvent.click(day('2026-05-08'));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-results',
        data: {
          startDate: '2026-04-09T00:00:00.000Z',
          endDate: '2026-05-08T23:59:59.999Z',
        },
      },
    ]);
  });

  it('locks the window of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(dateButton('Start and end dates').hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('offers a collecting phase its options and saves only the one switched on', () => {
    query.phases = [
      { ...review, rules: { proposals: { submit: true, edit: true } } },
    ];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    expect(editAfter.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('switch', { name: 'Blind review' })).toBeNull();

    fireEvent.click(screen.getByRole('switch', { name: 'Private' }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { proposals: { defaults: { hidden: true } } },
        },
      },
    ]);
  });

  it('offers a voting phase paper ballots and saves the rule', () => {
    query.phases = [review, vote];
    renderPage('e5f6a7b8');

    const paperBallots = screen.getByRole('switch', { name: 'Paper ballots' });
    expect(paperBallots.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(paperBallots);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-vote',
        data: { rulesPatch: { voting: { externalBallots: true } } },
      },
    ]);
  });

  it('offers a phase that takes no votes paper ballots and saves the rule on that phase', () => {
    query.phases = [develop, vote];
    renderPage('b7a6c5d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Paper ballots' }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-develop',
        data: { rulesPatch: { voting: { externalBallots: true } } },
      },
    ]);
  });

  it('offers no paper ballots while the flag is off, or on a review or results phase', () => {
    featureFlags.off.add('paper-ballots');
    query.phases = [review, vote, results];
    renderPage('e5f6a7b8');

    expect(screen.queryByRole('switch', { name: 'Paper ballots' })).toBeNull();

    featureFlags.off.clear();
    for (const slug of ['a1b2c3d4', 'f0e1d2c3']) {
      cleanup();
      renderPage(slug);

      expect(
        screen.queryByRole('switch', { name: 'Paper ballots' }),
      ).toBeNull();
    }
  });

  it('starts a review phase blind, and opens its reviews once switching it off is confirmed', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    expect(blind.getAttribute('aria-checked')).toBe('true');
    expect(
      screen
        .getByRole('switch', { name: 'Revision requests' })
        .getAttribute('aria-checked'),
    ).toBe('true');

    fireEvent.click(blind);
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off', hidden: true }),
    );
    expect(blind.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { reviews: { openReviews: true } } },
      },
    ]);
    expect(posthog.capture).not.toHaveBeenCalled();

    await act(async () => query.saves[0]?.onSuccess());

    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({
        process_id: 'instance-1',
        phase_id: 'review',
        enabled: true,
      }),
    );
  });

  it('keeps a review phase blind when switching it off is cancelled', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    fireEvent.click(blind);
    expect(
      screen.getByRole('alertdialog', { name: 'Turn off blind review?' }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel', hidden: true }),
    );

    expect(blind.getAttribute('aria-checked')).toBe('true');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('reports opening reviews only once a save of it succeeds, not when it fails', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Blind review' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Turn off', hidden: true }),
    );
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onFailure());

    expect(posthog.capture).not.toHaveBeenCalled();

    fireEvent.click(saveButton());
    await act(async () => query.saves[1]?.onSuccess());

    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({ phase_id: 'review', enabled: true }),
    );
  });

  it('reports no open-reviews change when a save leaves reviews as they were', async () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Revision requests' }));
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onSuccess());

    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it('is clean again once a switch is set back', () => {
    query.phases = [{ ...review, rules: { proposals: { submit: true } } }];
    renderPage('a1b2c3d4');

    const hidden = screen.getByRole('switch', {
      name: 'Private',
    });
    fireEvent.click(hidden);
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);

    fireEvent.click(hidden);
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('is clean again once a switch saved as off by the old builder is set back', () => {
    query.phases = [
      { ...review, rules: { proposals: { submit: true, edit: false } } },
    ];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    fireEvent.click(editAfter);
    fireEvent.click(editAfter);
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it.each([
    {
      name: 'Private',
      rules: { proposals: { submit: true, defaults: { hidden: false } } },
      confirms: false,
    },
    {
      name: 'Blind review',
      rules: { reviews: { submit: true, openReviews: false } },
      confirms: true,
    },
  ])(
    'is clean again once $name, saved as an explicit off rule, is set back',
    ({ name, rules, confirms }) => {
      query.phases = [{ ...review, rules }];
      renderPage('a1b2c3d4');

      const option = screen.getByRole('switch', { name });
      fireEvent.click(option);
      if (confirms) {
        fireEvent.click(
          screen.getByRole('button', { name: 'Turn off', hidden: true }),
        );
      }
      fireEvent.click(option);
      expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
    },
  );

  it('is clean again once inherited revision requests are set back', () => {
    query.config = { reviewsAllowRevisions: false };
    query.phases = [review];
    renderPage('a1b2c3d4');

    const revisions = screen.getByRole('switch', { name: 'Revision requests' });
    fireEvent.click(revisions);
    fireEvent.click(revisions);
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('removes a collecting option’s rule when it is switched off', () => {
    query.phases = [
      {
        ...review,
        rules: {
          proposals: { submit: true, edit: true, defaults: { hidden: true } },
        },
      },
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('switch', { name: 'Private' }));
    fireEvent.click(
      screen.getByRole('switch', { name: 'Edit after submitting' }),
    );
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { proposals: { edit: null, defaults: { hidden: null } } },
        },
      },
    ]);
  });

  it('removes the open-reviews rule when blind review is switched back on', async () => {
    query.phases = [
      { ...review, rules: { reviews: { submit: true, openReviews: true } } },
    ];
    renderPage('a1b2c3d4');

    const blind = screen.getByRole('switch', { name: 'Blind review' });
    expect(blind.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(blind);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onSuccess());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { reviews: { openReviews: null } } },
      },
    ]);
    expect(posthog.capture).toHaveBeenCalledExactlyOnceWith(
      'open_reviews_toggled',
      expect.objectContaining({ phase_id: 'review', enabled: false }),
    );
  });

  it('offers a develop phase the collecting options and saves them', () => {
    query.phases = [{ ...review, rules: { proposals: { develop: true } } }];
    renderPage('a1b2c3d4');

    expect(screen.queryByRole('switch', { name: 'Blind review' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Private' }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: { proposals: { defaults: { hidden: true } } },
        },
      },
    ]);
  });

  it('turns on editing after submitting when it was never set', () => {
    query.phases = [{ ...review, rules: { proposals: { submit: true } } }];
    renderPage('a1b2c3d4');

    const editAfter = screen.getByRole('switch', {
      name: 'Edit after submitting',
    });
    expect(editAfter.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(editAfter);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { proposals: { edit: true } } },
      },
    ]);
  });

  it.each([
    { role: 'collects', rules: { proposals: { submit: true, review: true } } },
    {
      role: 'develops',
      rules: { proposals: { develop: true }, reviews: { submit: true } },
    },
  ])(
    'offers every option to a legacy phase that $role and reviews',
    ({ rules }) => {
      query.phases = [{ ...review, rules }];
      renderPage('a1b2c3d4');

      expect(screen.getAllByRole('switch')).toHaveLength(5);
      for (const name of [
        'Invite only',
        'Private',
        'Edit after submitting',
        'Blind review',
        'Revision requests',
      ]) {
        expect(screen.getByRole('switch', { name })).toBeTruthy();
      }
    },
  );

  it.each([
    {
      when: 'the phase leaves it unset and the process allows them',
      config: { reviewsAllowRevisions: true },
      reviews: { submit: true },
      isOn: true,
    },
    {
      when: 'the phase turns them off though the process allows them',
      config: { reviewsAllowRevisions: true },
      reviews: { submit: true, allowRevisions: false },
      isOn: false,
    },
    {
      when: 'the phase turns them on though the process does not',
      config: { reviewsAllowRevisions: false },
      reviews: { submit: true, allowRevisions: true },
      isOn: true,
    },
  ])(
    'shows revision requests as $isOn when $when',
    ({ config, reviews, isOn }) => {
      query.config = config;
      query.phases = [{ ...review, rules: { reviews } }];
      renderPage('a1b2c3d4');

      expect(
        screen
          .getByRole('switch', { name: 'Revision requests' })
          .getAttribute('aria-checked'),
      ).toBe(String(isOn));
    },
  );

  it('reads unset revision requests from the process review settings', () => {
    query.config = { reviewsAllowRevisions: false };
    query.phases = [review];
    renderPage('a1b2c3d4');

    const revisions = screen.getByRole('switch', { name: 'Revision requests' });
    expect(revisions.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(revisions);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: { rulesPatch: { reviews: { allowRevisions: true } } },
      },
    ]);
  });

  it.each([
    { kind: 'voting', phase: vote },
    {
      kind: 'results',
      phase: { ...vote, phaseId: 'results', name: 'Results', rules: {} },
    },
  ])('offers a $kind phase only the invite-only option', ({ phase }) => {
    // With the flag on, a voting phase also offers paper ballots.
    featureFlags.off.add('paper-ballots');
    query.phases = [phase];
    renderPage('e5f6a7b8');

    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.getByRole('switch', { name: 'Invite only' })).toBeTruthy();
  });

  it('locks the options of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [
      { ...review, rules: { proposals: { submit: true, review: true } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    const options = screen.getAllByRole('switch');
    expect(options).toHaveLength(5);
    for (const option of options) {
      expect(option.hasAttribute('data-disabled')).toBe(true);
      fireEvent.click(option);
    }
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });

  it('leaves the options of the current phase open on a live process', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    for (const option of screen.getAllByRole('switch')) {
      expect(option.hasAttribute('data-disabled')).toBe(false);
    }
  });

  it('saves a review allocation chosen on a review phase with the phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          rulesPatch: {
            reviews: { policy: 'single_reviewer', scope: 'all' },
          },
        },
      },
    ]);
  });

  it('has no review allocation card on a voting phase', () => {
    query.phases = [vote];
    renderPage('e5f6a7b8');

    expect(screen.queryByText('Review allocation')).toBeNull();
  });

  it.each([
    ['published', true],
    ['draft', false],
    ['completed', false],
    ['cancelled', false],
  ])(
    'asks before changing the allocation once reviews are in only while the process is live (%s)',
    (status, asks) => {
      query.status = status;
      query.currentStateId = 'review';
      query.submittedCounts = [1];
      query.phases = [review];
      renderPage('a1b2c3d4');

      fireEvent.click(
        screen.getByRole('button', { name: 'Change review allocation' }),
      );
      fireEvent.click(
        screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));

      expect(
        screen.queryAllByRole('alertdialog', {
          name: 'Reviews have already started',
        }),
      ).toHaveLength(asks ? 1 : 0);
      if (!asks) {
        expect(screen.queryAllByRole('dialog')).toHaveLength(0);
        expect(screen.getByText('Divide evenly')).toBeTruthy();
      }
    },
  );

  it('changes the allocation of a live process’s later review phase without asking', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.submittedCounts = [1];
    query.phases = [vote, review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: /^Divide evenly(?! within)/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryAllByRole('alertdialog')).toHaveLength(0);
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    expect(screen.getByText('Divide evenly')).toBeTruthy();
  });

  it('locks the review allocation of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(
      screen
        .getByRole('button', { name: 'Change review allocation' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it.each([
    ['composed:pb', 'proposals'],
    ['composed:grant', 'applications'],
    ['composed:other', 'submissions'],
  ])(
    'names who reviews in a %s process after what it collects',
    (templateId, entries) => {
      query.templateId = templateId;
      query.phases = [intake, review, vote];
      renderPage('a1b2c3d4');

      fireEvent.click(screen.getByRole('tab', { name: /^Reviewers/ }));

      expect(
        screen.getByText(`The people who read and judge the ${entries}.`),
      ).toBeTruthy();
    },
  );

  it('names the entries after a grant process on every review setting', () => {
    query.templateId = 'composed:grant';
    query.phases = [
      intake,
      { ...review, reviewFormSchema: withRecommendation },
    ];
    renderPage('a1b2c3d4');

    for (const text of [
      'What reviewers fill in when they review an application.',
      'Reviewers can’t see each other’s reviews on an application.',
      'Reviewers can send an application back for changes.',
      'Any reviewer can review any application.',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    expect(
      within(
        screen.getByRole('dialog', { name: 'Review form preview' }),
      ).getByText(
        'This is what reviewers fill in for each application. Nothing you enter here is saved.',
      ),
    ).toBeTruthy();
  });

  it('names the entries after a grant process in each voting method', () => {
    query.templateId = 'composed:grant';
    query.phases = [intake, vote];
    renderPage('e5f6a7b8');

    for (const text of [
      'Voters select the applications they support, up to a set number of votes.',
      'Voters build a bundle of applications that fits within a shared budget.',
      'Voters order the applications from most to least preferred.',
    ]) {
      expect(screen.getByText(text, { exact: false })).toBeTruthy();
    }
  });

  it('calls entries ideas before a PB Development phase and proposals after it', () => {
    query.templateId = 'composed:pb';
    query.phases = [intake, develop, review];
    const { unmount } = renderPage(intake.slug);

    expect(screen.getByRole('tab', { name: 'Idea form' })).toBeTruthy();

    unmount();
    renderPage('a1b2c3d4');
    fireEvent.click(screen.getByRole('tab', { name: /^Reviewers/ }));

    expect(
      screen.getByText('The people who read and judge the proposals.'),
    ).toBeTruthy();
  });

  it('lists the reviewers to assign by hand on the current phase set to manual', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [
      { ...review, rules: { reviews: { submit: true, policy: 'none' } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('tab', { name: /^Reviewers/ }));

    expect(
      screen.getByText(
        'Give people the reviewer role and they will appear here, ready to take proposals.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('The people who read and judge the submissions.'),
    ).toBeTruthy();
  });

  it('keeps inviting reviewers on the current phase set to manual', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [
      { ...openReview, rules: { reviews: { submit: true, policy: 'none' } } },
      vote,
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

    expect(
      screen.getByText(
        'Give people the reviewer role and they will appear here, ready to take proposals.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
  });

  it('lists the reviewers when an older decision is set to manual in its process settings', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.config = { reviewsPolicy: 'none' };
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('tab', { name: /^Reviewers/ }));

    expect(
      screen.getByText(
        'Give people the reviewer role and they will appear here, ready to take proposals.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('The people who read and judge the submissions.'),
    ).toBeTruthy();
  });

  it('keeps the reviewers tab on invitees until a switch to manual is saved', () => {
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [openReview, vote];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Change review allocation' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Review allocation' });
    fireEvent.click(
      within(dialog).getByRole('radio', { name: /I will manually assign/ }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

    expect(screen.queryByText('No reviewers yet')).toBeNull();
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
  });

  it.each<[string, string, string | null, 'none' | undefined]>([
    ['a draft', 'draft', null, 'none'],
    ['a phase not set to manual', 'published', 'review', undefined],
    ['a phase the process has left', 'published', 'vote', 'none'],
    ['a completed process', 'completed', 'review', 'none'],
    ['a cancelled process', 'cancelled', 'review', 'none'],
  ])(
    'keeps the reviewers tab on invitees on %s',
    (_, status, currentStateId, policy) => {
      query.status = status;
      query.currentStateId = currentStateId;
      query.phases = [
        { ...openReview, rules: { reviews: { submit: true, policy } } },
        vote,
      ];
      renderPage('a1b2c3d4');

      fireEvent.click(screen.getByRole('tab', { name: 'Reviewers' }));

      expect(screen.queryByText('No reviewers yet')).toBeNull();
      expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    },
  );

  it('creates the phase’s form row from the form it falls back to', () => {
    query.phaseForm = form;
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Goal' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          formSchemas: [
            {
              type: 'proposal',
              schema: { ...form, required: ['title', 'goal'] },
            },
          ],
        },
      },
    ]);
  });

  it('edits the phase’s form row in place', () => {
    query.phaseForm = form;
    query.phaseFormId = 'form-1';
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Goal' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      {
        phaseId: 'row-review',
        data: {
          formSchemas: [
            {
              type: 'proposal',
              id: 'form-1',
              schema: { ...form, required: ['title', 'goal'] },
            },
          ],
        },
      },
    ]);
  });

  describe('confirming a form change on the current phase', () => {
    const requireGoal = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Settings for Goal' }),
      );
      fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    };
    const updateButton = () => screen.getByRole('button', { name: 'Update' });
    const launchWithForm = () => {
      query.status = 'published';
      query.currentStateId = 'review';
      query.phaseForm = form;
      query.phaseFormId = 'form-1';
    };
    const savedForm = {
      phaseId: 'row-review',
      data: {
        formSchemas: [
          {
            type: 'proposal',
            id: 'form-1',
            schema: { ...form, required: ['title', 'goal'] },
          },
        ],
      },
    };

    it('asks before the form changes, then saves on confirm', async () => {
      launchWithForm();
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      requireGoal();
      const update = updateButton();
      fireEvent.click(update);

      const dialog = screen.getByRole('alertdialog', {
        name: "Update this phase's form?",
      });
      expect(dialog.textContent).toContain(
        'Any proposals already started in this phase will use the changed form.',
      );
      expect(query.saves).toEqual([]);

      fireEvent.click(screen.getByRole('button', { name: 'Update form' }));

      expect(query.saves.map((call) => call.input)).toEqual([savedForm]);
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(update));
      expect(update.hasAttribute('disabled')).toBe(false);
      expect(update.matches('[aria-disabled="true"]')).toBe(true);
    });

    it.each(['completed', 'cancelled'])(
      'asks on the current phase of a %s decision too',
      (status) => {
        launchWithForm();
        query.status = status;
        query.phases = [collect, vote];
        renderPage('a1b2c3d4');

        requireGoal();
        fireEvent.click(updateButton());

        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(query.saves).toEqual([]);
      },
    );

    it('closes the question once the phase locks under it', async () => {
      launchWithForm();
      query.phases = [collect, vote];
      const { rerender } = renderPage('a1b2c3d4');

      requireGoal();
      fireEvent.click(updateButton());
      expect(screen.getByRole('alertdialog')).toBeTruthy();
      query.currentStateId = 'vote';
      rerender(page('a1b2c3d4'));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
      await waitFor(() => expect(document.activeElement).toBe(updateButton()));
      expect(updateButton().hasAttribute('disabled')).toBe(false);
      expect(updateButton().matches('[aria-disabled="true"]')).toBe(true);
    });

    it('closes the question once a refresh lands the same form change', async () => {
      launchWithForm();
      query.phases = [collect, vote];
      const { rerender } = renderPage('a1b2c3d4');

      requireGoal();
      fireEvent.click(updateButton());
      expect(screen.getByRole('alertdialog')).toBeTruthy();
      query.phaseForm = { ...form, required: ['title', 'goal'] };
      rerender(page('a1b2c3d4'));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
    });

    it('closes the question once a refresh makes a later vote spend from the removed budget field', async () => {
      launchWithForm();
      query.phaseForm = {
        ...form,
        properties: {
          ...form.properties,
          budget: { type: 'object', 'x-format': 'money' },
        },
        'x-field-order': [...(form['x-field-order'] ?? []), 'budget'],
      };
      query.phases = [collect, vote];
      const { rerender } = renderPage('a1b2c3d4');

      fireEvent.click(screen.getByRole('button', { name: /^Amount/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete Amount' }));
      fireEvent.click(updateButton());
      expect(screen.getByRole('alertdialog')).toBeTruthy();
      query.phases = [
        collect,
        { ...vote, rules: { voting: { submit: true, voterBudget: 500 } } },
      ];
      rerender(page('a1b2c3d4'));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
      fireEvent.click(updateButton());
      expect(query.saves).toEqual([]);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(toast.error).toHaveBeenCalledTimes(1);
    });

    it('keeps the edit unsaved and returns to Update on cancel', async () => {
      launchWithForm();
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      requireGoal();
      fireEvent.click(updateButton());
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
      await waitFor(() => expect(document.activeElement).toBe(updateButton()));
      expect(screen.getByText('Unsaved changes')).toBeTruthy();

      fireEvent.click(updateButton());
      fireEvent.click(screen.getByRole('button', { name: 'Update form' }));
      expect(query.saves.map((call) => call.input)).toEqual([savedForm]);
    });

    it('keeps the edit unsaved and returns to Update on Escape', async () => {
      launchWithForm();
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      requireGoal();
      fireEvent.click(updateButton());
      fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
      await waitFor(() => expect(document.activeElement).toBe(updateButton()));
      expect(screen.getByText('Unsaved changes')).toBeTruthy();
    });

    it('saves a rename made with the form change on confirm', () => {
      launchWithForm();
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      rename('Submissions', 'Applications');
      requireGoal();
      fireEvent.click(updateButton());
      fireEvent.click(screen.getByRole('button', { name: 'Update form' }));

      expect(query.saves.map((call) => call.input)).toEqual([
        { ...savedForm, name: 'Applications' },
      ]);
    });

    it('saves a draft decision without asking', () => {
      query.currentStateId = 'review';
      query.phaseForm = form;
      query.phaseFormId = 'form-1';
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      requireGoal();
      fireEvent.click(saveButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(query.saves.map((call) => call.input)).toEqual([savedForm]);
    });

    it('saves an upcoming phase without asking', () => {
      launchWithForm();
      const upcoming = {
        ...collect,
        id: 'row-next',
        slug: 'c9d8e7f6',
        phaseId: 'next',
      };
      query.phases = [collect, upcoming];
      renderPage('c9d8e7f6');

      requireGoal();
      fireEvent.click(updateButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(query.saves.map((call) => call.input)).toEqual([
        { ...savedForm, phaseId: 'row-next' },
      ]);
    });

    it('saves other changes to the current phase without asking', () => {
      launchWithForm();
      query.phases = [collect, vote];
      renderPage('a1b2c3d4');

      rename('Submissions', 'Applications');
      fireEvent.click(updateButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(query.saves.map((call) => call.input)).toEqual([
        { phaseId: 'row-review', name: 'Applications' },
      ]);
    });
  });

  it('holds the next save until the new form row’s id is loaded', async () => {
    let loadForm = () => {};
    utils.decision.getPhaseFormSchemas.invalidate.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        loadForm = resolve;
      }),
    );
    query.phaseForm = form;
    query.phases = [collect];
    const { rerender } = renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: /^Goal/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Goal' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    fireEvent.click(saveButton());
    const savedForm = { ...form, required: ['title', 'goal'] };
    await act(async () => query.saves[0]?.onSuccess());
    rename('Submissions', 'Applications');

    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(utils.decision.getPhaseFormSchemas.invalidate).toHaveBeenCalledWith(
      { processInstanceId: 'instance-1', phaseId: 'review' },
      { refetchType: 'all' },
    );

    query.phaseForm = savedForm;
    query.phaseFormId = 'form-1';
    rerender(page('a1b2c3d4'));
    await act(async () => loadForm());
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Goal' }));
    fireEvent.click(screen.getByRole('switch', { name: /^Required/ }));
    fireEvent.click(saveButton());

    expect(query.saves.at(-1)?.input).toEqual({
      phaseId: 'row-review',
      name: 'Applications',
      data: {
        formSchemas: [{ type: 'proposal', id: 'form-1', schema: form }],
      },
    });
  });

  it('adds a field without an error, and blocks the save until every new field has a name', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));

    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
    expect(screen.queryByText('Field label is required')).toBeNull();
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe(
      'Unsaved changes',
    );

    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('2 fields need attention', {
      id: 'phase-save-blocked',
    });
    const names = screen.getAllByRole('textbox', { name: /Field name/ });
    expect(document.activeElement).toBe(names[0]);
    expect(screen.getAllByText('Field label is required')).toHaveLength(2);

    act(() => saveButton().focus());
    fireEvent.click(saveButton());
    expect(document.activeElement).toBe(names[0]);
    expect(toast.error).toHaveBeenCalledTimes(2);
    expect(toast.error).toHaveBeenLastCalledWith('2 fields need attention', {
      id: 'phase-save-blocked',
    });

    names.forEach((name, index) =>
      fireEvent.change(name, { target: { value: `Field ${index}` } }),
    );
    expect(screen.queryByText('Field label is required')).toBeNull();
    fireEvent.click(saveButton());

    expect(query.saves).toHaveLength(1);
  });

  it('blocks a save with a budget maximum below 1 and takes the admin to the maximum', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Amount' }));
    const max = screen.getByRole('textbox', { name: 'Max amount' });
    fireEvent.change(max, { target: { value: '0' } });
    fireEvent.blur(max);
    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
    expect(document.activeElement).toBe(max);
    expect(describedText(max)).toContain(
      'Enter a maximum of at least 1, or leave it blank.',
    );
  });

  it('takes down the blocked-save toast once a save goes through', async () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.click(saveButton());
    expect(query.saves).toEqual([]);
    expect(toast.dismiss).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Goal' },
    });
    fireEvent.click(saveButton());
    expect(query.saves).toHaveLength(1);
    await act(async () => query.saves.at(-1)?.onSuccess());

    expect(toast.dismiss).toHaveBeenCalledWith('phase-save-blocked');
  });

  it('blocks a save with a negative character limit and takes the admin to the limit', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Field name/ }), {
      target: { value: 'Goal' },
    });
    const limit = screen.getByRole('textbox', { name: 'Character limit' });
    fireEvent.change(limit, { target: { value: '-5' } });
    fireEvent.click(saveButton());

    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
    expect(document.activeElement).toBe(limit);
    expect(describedText(limit)).toBe('Enter a whole number of at least 1.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes the admin to the setup tab when a save is blocked from the people tab', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.click(screen.getByRole('tab', { name: /^Participants/ }));
    expect(screen.queryByRole('textbox', { name: /Field name/ })).toBeNull();

    fireEvent.click(saveButton());

    expect(
      screen
        .getByRole('tab', { name: /^Participants/ })
        .getAttribute('aria-selected'),
    ).toBe('false');
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: /Field name/ }),
    );
    expect(screen.getByText('Field label is required')).toBeTruthy();
  });

  it('keeps a field added after a blocked save clean across a visit to the people tab', () => {
    query.phases = [collect];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Text' }));
    const setupTab = screen
      .getAllByRole('tab')
      .find((tab) => tab.getAttribute('aria-selected') === 'true');
    fireEvent.click(screen.getByRole('tab', { name: /^Participants/ }));
    fireEvent.click(setupTab ?? document.body);

    expect(screen.getAllByText('Field label is required')).toHaveLength(1);
  });

  it('saves other changes without the form, even when the inherited form has a broken field', async () => {
    query.phaseForm = {
      ...form,
      properties: {
        ...form.properties,
        goal: { type: 'string', title: '', 'x-format': 'short-text' },
      },
    };
    query.phases = [collect];
    renderPage('a1b2c3d4');

    rename('Submissions', 'Applications');
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onSuccess());

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-review', name: 'Applications' },
    ]);
    expect(
      utils.decision.getPhaseFormSchemas.invalidate,
    ).not.toHaveBeenCalled();
  });

  it('only lists the form of a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phaseForm = form;
    query.phases = [collect, vote];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Goal')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Goal/ })).toBeNull();
  });

  it('says a phase the live process has left is view-only', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    const notice = screen.getByRole('note');
    expect(within(notice).getByText('This phase is view-only')).toBeTruthy();
  });

  it.each<[string, string, string | null]>([
    ['a draft', 'draft', null],
    ['the current phase', 'published', 'review'],
  ])('says nothing about view-only on %s', (_, status, currentStateId) => {
    query.status = status;
    query.currentStateId = currentStateId;
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(screen.queryByRole('note')).toBeNull();
  });

  it.each<[string, string, string, string | null, string | null]>([
    ['a draft phase', 'a1b2c3d4', 'draft', null, null],
    ['a phase after the current one', 'e5f6a7b8', 'published', 'review', null],
    [
      'the current phase of a live process',
      'e5f6a7b8',
      'published',
      'vote',
      "The process has already reached this phase, so it can't be deleted.",
    ],
    [
      'a phase of a finished process',
      'e5f6a7b8',
      'completed',
      'results',
      "The process has ended, so its phases can't be deleted.",
    ],
  ])(
    'offers to delete %s, or says why not',
    (_, phaseSlug, status, currentStateId, reason) => {
      query.status = status;
      query.currentStateId = currentStateId;
      query.phases = [review, vote, results];
      renderPage(phaseSlug);

      fireEvent.click(
        screen.getByRole('button', { name: 'Delete this phase' }),
      );

      const dialog = within(screen.getByRole('alertdialog'));
      if (reason === null) {
        expect(
          dialog.getByRole('button', { name: 'Delete phase' }),
        ).toBeTruthy();
      } else {
        expect(dialog.getByText(reason)).toBeTruthy();
        expect(
          dialog.queryByRole('button', { name: 'Delete phase' }),
        ).toBeNull();
      }
    },
  );

  it('disables Delete on the results phase', () => {
    query.phases = [review, vote, results];
    renderPage('f0e1d2c3');

    const button = screen.getByRole('button', { name: 'Delete this phase' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('deletes an upcoming phase and returns to the overview', async () => {
    query.phases = [review, vote, results];
    renderPage('e5f6a7b8');

    fireEvent.click(screen.getByRole('button', { name: 'Delete this phase' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Delete phase',
      }),
    );
    await act(async () => {
      for (const answer of server.unanswered.splice(0)) {
        await answer();
      }
    });

    expect(query.writes).toEqual([
      { name: 'delete', input: { phaseId: 'row-vote' } },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Phase deleted.');
    expect(navigation.replace).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`/decisions/${SLUG}$`)),
    );
  });

  it("names the Develop phase that needs this phase's proposals", () => {
    query.status = 'draft';
    query.currentStateId = null;
    query.phases = [
      vote,
      { ...review, name: 'Submit', rules: { proposals: { submit: true } } },
      {
        ...review,
        id: 'row-refine',
        slug: 'b7a6c5d4',
        phaseId: 'refine',
        name: 'Refine',
        rules: { proposals: { develop: true } },
      },
      lateCollect,
      results,
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Delete this phase' }));

    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Participants submit proposals in this phase, and Refine develops them. Delete that phase first.',
    );
  });

  it.each([
    {
      kept: 'a first phase that collects input when another kind would take its place',
      phases: [collect, vote, lateCollect, results],
      message:
        "A process starts with a phase that collects input, so this one can't be deleted.",
    },
    {
      kept: 'the only phase that collects input',
      phases: [collect, vote, results],
      message:
        "Every process needs a phase that collects input, so this one can't be deleted.",
    },
  ])('keeps $kept', ({ phases, message }) => {
    query.status = 'draft';
    query.currentStateId = null;
    query.phases = phases;
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Delete this phase' }));

    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText(message)).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Delete phase' })).toBeNull();
  });
});

describe('ProcessAdminPhasePage people tab', () => {
  const inviteOnlyVote = { ...vote, inviteOnly: true };
  const inviteOnlyReview = { ...review, inviteOnly: true };

  const invitee = (
    email: string,
    status: PhaseInvitee['status'],
    name: string | null = null,
  ): PhaseInvitee => ({
    email,
    name,
    profile: null,
    status,
    source: 'invited',
    at: new Date().toISOString(),
  });

  /** Takes part through what they hold on the decision, not the invite list. */
  const participant = (
    email: string,
    name: string | null = null,
  ): PhaseInvitee => ({
    ...invitee(email, 'joined', name),
    source: 'participant',
  });

  /** Puts three people on a phase's list on the server. Takes the phase's row id. */
  const seedInvitees = (phaseRowId: string) => {
    query.invitees[phaseRowId] = [
      invitee('ada@example.org', 'joined', 'Ada Lovelace'),
      invitee('grace@example.org', 'joined'),
      invitee('alan@example.org', 'invited'),
    ];
  };

  const settleWrites = () =>
    act(async () => {
      for (const answer of server.unanswered.splice(0)) {
        await answer();
      }
    });

  const peopleTab = (name: string) =>
    screen.getByRole('tab', { name: new RegExp(`^${name}`) });

  const openPeople = (name: string) => fireEvent.click(peopleTab(name));

  const inviteOnlySwitch = () =>
    screen.getByRole('switch', { name: 'Invite only' });

  const personPicker = () =>
    screen.getByRole('combobox', { name: 'Type a name or email address' });
  const NO_MATCH =
    'No one on Common matches — finish typing an email to add them.';

  const toastText = (shown: typeof toast.success) =>
    render(<>{shown.mock.lastCall?.[0]}</>).container.textContent;

  const row = (index: number) => {
    const item = screen.getAllByRole('listitem')[index];
    if (!item) {
      throw new Error(`No row ${index}`);
    }
    return within(item);
  };

  it('says a phase is open to anyone until it is made invite only', async () => {
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    expect(query.listReads).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Make invite only' }));

    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toContain('No voters yet');
    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('true');
    expect(within(peopleTab('Voters')).getByText('0 people')).toBeTruthy();
    // People can be added before the switch is saved.
    expect(
      screen
        .getByRole('button', { name: 'Add voters' })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
    expect(query.writes).toEqual([]);
    expect(query.saves).toEqual([]);

    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-vote', data: { inviteOnly: true } },
    ]);
  });

  it('lists the people of a saved phase whose invite only was never set', () => {
    seedInvitees('row-vote');
    query.phases = [vote];
    renderPage('e5f6a7b8');

    openPeople('Voters');

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('true');
    expect(within(peopleTab('Voters')).getByText('3 people')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByText('Open to anyone with the link')).toBeNull();
  });

  it('says a phase with invite only switched off is open to anyone', () => {
    seedInvitees('row-vote');
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    openPeople('Voters');

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(query.listReads).toEqual([]);
  });

  it('keeps the make invite only action in the flow after the message', () => {
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    const note = screen.getByRole('note');
    const message = within(note).getByText(
      'Prefer a closed group? Switch to invite only.',
    );
    const action = within(note).getByRole('button', {
      name: 'Make invite only',
    });
    const slot = action.closest('[data-slot="alert-action"]');

    expect(
      message.compareDocumentPosition(action) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(slot?.classList.contains('absolute')).toBe(false);
    expect(note.className).not.toContain('pe-20');
  });

  it('saves invite only with the update, not at once', async () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [openVote];
    renderPage('e5f6a7b8');
    const update = () => screen.getByRole('button', { name: 'Update' });

    expect(update().matches('[aria-disabled="true"]')).toBe(true);
    fireEvent.click(inviteOnlySwitch());
    openPeople('Voters');

    expect(screen.getByText('No voters yet')).toBeTruthy();
    expect(query.saves).toEqual([]);
    expect(update().matches('[aria-disabled="true"]')).toBe(false);

    fireEvent.click(update());

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-vote', data: { inviteOnly: true } },
    ]);
  });

  it('saves a rename and invite only in one save', () => {
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    rename('Vote', 'Final vote');
    fireEvent.click(inviteOnlySwitch());

    expect(query.saves).toEqual([]);
    fireEvent.click(saveButton());

    expect(query.saves.map((call) => call.input)).toEqual([
      { phaseId: 'row-vote', name: 'Final vote', data: { inviteOnly: true } },
    ]);
  });

  it('keeps invite only switched when the save fails', async () => {
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    fireEvent.click(inviteOnlySwitch());
    fireEvent.click(saveButton());
    await act(async () => query.saves[0]?.onFailure());

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('true');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('has nothing to save once invite only is switched back', () => {
    query.phases = [openVote];
    renderPage('e5f6a7b8');

    fireEvent.click(inviteOnlySwitch());
    fireEvent.click(inviteOnlySwitch());

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('false');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('keeps the list when invite only is switched off and on again', () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');

    fireEvent.click(inviteOnlySwitch());
    fireEvent.click(inviteOnlySwitch());
    openPeople('Voters');

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows where each invitee has got to on a live process', () => {
    seedInvitees('row-vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');

    openPeople('Voters');
    expect(within(peopleTab('Voters')).getByText('3 people')).toBeTruthy();
    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(row(0).getByText('Joined')).toBeTruthy();
    expect(row(1).getByText('grace@example.org')).toBeTruthy();
    expect(row(1).getByText('Joined')).toBeTruthy();
    expect(row(2).getByText('Invited')).toBeTruthy();
  });

  it('calls an invitee added rather than invited while the process is a draft', () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');

    openPeople('Voters');

    expect(row(2).getByText('Added')).toBeTruthy();
  });

  it('lists the participants in the same list as the invitees, with no row menu', () => {
    query.invitees['row-vote'] = [
      invitee('alan@example.org', 'invited'),
      participant('ada@example.org', 'Ada Lovelace'),
    ];
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(row(0).getByText('alan@example.org')).toBeTruthy();
    expect(row(1).getByText('Ada Lovelace')).toBeTruthy();
    expect(row(1).getByText('Joined')).toBeTruthy();
    expect(row(1).queryByRole('button')).toBeNull();
    expect(
      screen.getAllByRole('button', { name: /^Actions for/ }),
    ).toHaveLength(1);
  });

  it('counts the invitees and the participants on the tab', () => {
    query.invitees['row-vote'] = [
      invitee('alan@example.org', 'invited'),
      participant('ada@example.org', 'Ada Lovelace'),
      participant('grace@example.org'),
    ];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');

    expect(within(peopleTab('Voters')).getByText('3 people')).toBeTruthy();
  });

  it('shows the participants and keeps the add action when nobody is on the list', () => {
    query.invitees['row-vote'] = [
      participant('ada@example.org', 'Ada Lovelace'),
    ];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(within(peopleTab('Voters')).getByText('1 person')).toBeTruthy();
    expect(screen.queryByText('No voters yet')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add voters' })).toBeTruthy();
  });

  it('does not offer a participant in the picker', async () => {
    query.invitees['row-vote'] = [
      invitee('alan@example.org', 'invited'),
      participant('ada@example.org', 'Ada Lovelace'),
    ];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    await userEvent.type(personPicker(), 'ada@example.org');

    expect(await screen.findByText(NO_MATCH)).toBeTruthy();
    expect(screen.queryByRole('option')).toBeNull();
    expect(query.writes).toEqual([]);
  });

  it('keeps a participant listed when an invitee is removed', async () => {
    query.invitees['row-vote'] = [
      invitee('alan@example.org', 'invited'),
      participant('ada@example.org', 'Ada Lovelace'),
    ];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    await settleWrites();

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText('No voters yet')).toBeNull();
  });

  it('keeps the page and drops the count when the list does not load', () => {
    query.listError = new Error('list failed');
    query.phases = [inviteOnlyVote];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPage('e5f6a7b8');

    openPeople('Voters');

    expect(heading()).toBe('Vote');
    expect(peopleTab('Voters').textContent).toBe('Voters');
    expect(
      screen.getByText('This list did not load. Reload the page to try again.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add voters' })).toBeNull();
  });

  it('locks invite only on a phase the live process has left', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [openReview, vote];
    renderPage('a1b2c3d4');

    expect(inviteOnlySwitch().hasAttribute('data-disabled')).toBe(true);
    openPeople('Reviewers');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Make invite only' }),
    ).toBeNull();
  });

  it('offers a phase that is not saved yet no invite only and reads no list for it', () => {
    query.phases = [{ ...inviteOnlyVote, id: null }];
    renderPage('e5f6a7b8');

    expect(inviteOnlySwitch().hasAttribute('data-disabled')).toBe(true);
    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('false');
    openPeople('Voters');
    expect(screen.getByText('Open to anyone with the link')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Make invite only' }),
    ).toBeNull();
    expect(query.listReads).toEqual([]);
  });

  it('shows the invitees of a phase the live process has left, read only', () => {
    seedInvitees('row-review');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyReview, vote];
    renderPage('a1b2c3d4');

    openPeople('Reviewers');

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('true');
    expect(inviteOnlySwitch().hasAttribute('data-disabled')).toBe(true);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('lists and counts the invitees on a phase set to manual', () => {
    seedInvitees('row-review');
    query.status = 'published';
    query.currentStateId = 'review';
    query.phases = [
      {
        ...inviteOnlyReview,
        rules: { reviews: { submit: true, policy: 'none' } },
      },
      vote,
    ];
    renderPage('a1b2c3d4');

    openPeople('Reviewers');

    expect(within(peopleTab('Reviewers')).getByText('3 people')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('adds the typed addresses to a draft phase in one go, then stops offering them', async () => {
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    const dialog = screen.getByRole('dialog', { name: 'Add voters' });
    const submit = () =>
      within(dialog).getByRole('button', {
        name: /^Add (voters|\d+ people|\d+ person)$/,
      });
    expect(submit().textContent).toBe('Add voters');
    expect(submit().hasAttribute('disabled')).toBe(true);

    await userEvent.type(personPicker(), 'New@Example.org');
    fireEvent.click(
      await screen.findByRole('option', {
        name: /^Invite .New@Example\.org. Emailed when you launch$/,
      }),
    );
    expect(query.writes).toEqual([]);
    // Already picked, so it is not offered again.
    await userEvent.type(personPicker(), 'new@example.org');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole('option')).toBeNull();
    await userEvent.clear(personPicker());
    await userEvent.type(personPicker(), 'other@example.org');
    fireEvent.click(await screen.findByRole('option'));

    expect(submit().textContent).toBe('Add 2 people');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove other@example.org' }),
    );
    expect(submit().textContent).toBe('Add 1 person');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add 1 person' }),
    );
    expect(query.writes).toEqual([
      { name: 'add', input: { phaseId: 'row-vote', email: 'New@Example.org' } },
    ]);

    await settleWrites();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toastText(toast.success)).toBe('Added 1 person');
    expect(row(0).getByText('new@example.org')).toBeTruthy();
    expect(row(0).getByText('Added')).toBeTruthy();
    expect(within(peopleTab('Voters')).getByText('1 person')).toBeTruthy();
    expect(screen.getByText('Invites will send when you launch')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    await userEvent.type(personPicker(), 'NEW@example.org');
    expect(await screen.findByText(NO_MATCH)).toBeTruthy();
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('filters the list of a live phase by status', () => {
    seedInvitees('row-vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    const filters = within(
      screen.getByRole('group', { name: 'Filter the list' }),
    );

    expect(filters.getByRole('button', { name: 'All 3' })).toBeTruthy();
    fireEvent.click(filters.getByRole('button', { name: 'Invited 1' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(row(0).getByText('alan@example.org')).toBeTruthy();
    expect(
      filters
        .getByRole('button', { name: 'Invited 1' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('says so when nobody matches the filter', () => {
    query.invitees['row-vote'] = [invitee('ada@example.org', 'joined')];
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Invited 0' }));

    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.getByText('No one here yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add voters' })).toBeTruthy();
  });

  it('asks the server for the people of the status picked', () => {
    seedInvitees('row-vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(query.listInputs.at(-1)).toEqual({ phaseId: 'row-vote' });
    fireEvent.click(screen.getByRole('button', { name: 'Joined 2' }));

    expect(query.listInputs.at(-1)).toEqual({
      phaseId: 'row-vote',
      status: 'joined',
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('loads the next page at the end of the list and counts everyone before it has', () => {
    seedInvitees('row-vote');
    query.pageSize = 2;
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');

    expect(within(peopleTab('Voters')).getByText('3 people')).toBeTruthy();
    openPeople('Voters');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'All 3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Invited 1' })).toBeTruthy();

    scrollToListEnd();

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('stops asking for a page that failed until the admin asks again', () => {
    seedInvitees('row-vote');
    query.pageSize = 2;
    query.nextPageFailed = true;
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    scrollToListEnd();

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('alert').textContent).toContain(
      'The next people did not load.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('pages each status on its own', () => {
    seedInvitees('row-vote');
    query.pageSize = 1;
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    scrollToListEnd();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    scrollAwayFromListEnd();

    fireEvent.click(screen.getByRole('button', { name: 'Joined 2' }));

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('removes someone from a loaded page and counts one fewer', async () => {
    seedInvitees('row-vote');
    query.pageSize = 2;
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    scrollToListEnd();

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await settleWrites();

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('list').textContent).not.toContain('grace');
    expect(screen.getByRole('button', { name: 'All 2' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Joined 1' })).toBeTruthy();
    expect(within(peopleTab('Voters')).getByText('2 people')).toBeTruthy();
  });

  it('shows people beyond the first page as present, not as an empty list', () => {
    query.invitees['row-vote'] = [invitee('ada@example.org', 'joined')];
    query.pageSize = 0;
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(screen.queryByText('No voters yet')).toBeNull();
    expect(screen.queryByText('No one here yet')).toBeNull();
  });

  it('has no filters on a draft, and none without people', () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(screen.queryByRole('group', { name: 'Filter the list' })).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('adds the valid addresses of a pasted list, once each', async () => {
    query.invitees['row-vote'] = [invitee('alan@example.org', 'invited')];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    const dialog = screen.getByRole('dialog', { name: 'Add voters' });
    await userEvent.click(personPicker());
    await userEvent.paste(
      'one@example.org, two@example.org;ONE@example.org\nnot-an-email alan@example.org',
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add 2 people' }),
    );
    await settleWrites();

    expect(query.writes.map((write) => write.input)).toEqual([
      { phaseId: 'row-vote', email: 'one@example.org' },
      { phaseId: 'row-vote', email: 'two@example.org' },
    ]);
    expect(toastText(toast.success)).toBe('Added 2 people');
  });

  it('holds no more people than the server takes in a minute', async () => {
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    const dialog = screen.getByRole('dialog', { name: 'Add voters' });
    await userEvent.click(personPicker());
    await userEvent.paste(
      Array.from({ length: 31 }, (_, index) => `p${index}@example.org`).join(
        ' ',
      ),
    );

    expect(
      within(dialog).getByRole('button', { name: 'Add 30 people' }),
    ).toBeTruthy();
    expect(dialog.textContent).toContain(
      'You can add up to 30 people at a time.',
    );
    expect(dialog.textContent).not.toContain('p30@example.org');
  });

  it('keeps the dialog open on the people the server did not add', async () => {
    query.failing = ['add'];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    const dialog = screen.getByRole('dialog', { name: 'Add voters' });
    await userEvent.type(personPicker(), 'new@example.org');
    fireEvent.click(await screen.findByRole('option'));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add 1 person' }),
    );
    await settleWrites();

    expect(dialog.textContent).toContain('1 person was not added. Try again.');
    expect(
      within(dialog).getByRole('button', { name: 'Remove new@example.org' }),
    ).toBeTruthy();
    expect(logger.error).toHaveBeenCalled();
    expect(query.invitees['row-vote'] ?? []).toEqual([]);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('adds nobody when the dialog is cancelled', async () => {
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    const dialog = screen.getByRole('dialog', { name: 'Add voters' });
    await userEvent.type(personPicker(), 'new@example.org');
    fireEvent.click(await screen.findByRole('option'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(query.writes).toEqual([]);
    expect(screen.getByText('No voters yet')).toBeTruthy();
  });

  it('adds a person found by name on a live phase and sends no invite yet', async () => {
    query.searchResults = [
      {
        results: [
          {
            id: 'p1',
            name: 'Ada Lovelace',
            user: { email: 'ada@example.org' },
          },
        ],
      },
    ];
    query.accounts = { 'ada@example.org': 'Ada Lovelace' };
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    await userEvent.type(personPicker(), 'Ada');
    fireEvent.click(
      await screen.findByRole('option', { name: /Ada Lovelace/ }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 person' }));
    await settleWrites();

    expect(query.writes[0]?.input).toEqual({
      phaseId: 'row-vote',
      email: 'ada@example.org',
    });
    expect(row(0).getByText('Ada Lovelace')).toBeTruthy();
    expect(row(0).getByText('Added')).toBeTruthy();
    expect(query.writes.map((write) => write.name)).toEqual(['add']);
    expect(toast.success).toHaveBeenCalledWith('Added 1 person');
  });

  it('says on a live phase that an invite goes out when the phase is updated', async () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    expect(
      screen.getByText(
        'Type or paste email addresses — each person is invited when you update the phase.',
      ),
    ).toBeTruthy();
    await userEvent.type(personPicker(), 'new@example.org');

    expect(
      await screen.findByRole('option', {
        name: /^Invite .new@example\.org. Emailed when you update$/,
      }),
    ).toBeTruthy();
  });

  describe('with an invite that waits for the save', () => {
    const updateButton = () => screen.getByRole('button', { name: 'Update' });
    const isDisabled = () => updateButton().matches('[aria-disabled="true"]');
    const sends = () => query.writes.filter((write) => write.name === 'send');

    beforeEach(() => {
      query.invitees['row-review'] = [
        invitee('ada@example.org', 'joined', 'Ada Lovelace'),
        invitee('alan@example.org', 'added'),
      ];
      query.status = 'published';
      query.currentStateId = 'review';
      query.phases = [inviteOnlyReview, vote];
    });

    it('lists the person as added, with no resend, and says when the invite goes out', async () => {
      renderPage('a1b2c3d4');
      openPeople('Reviewers');

      expect(row(1).getByText('Added')).toBeTruthy();
      expect(
        screen.getByText('Invites will send when you update'),
      ).toBeTruthy();
      expect(
        screen.getByText('1 person is added but not invited yet.'),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Added 1' })).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: 'Actions for alan@example.org' }),
      );
      expect(
        screen.queryByRole('menuitem', { name: 'Resend invite' }),
      ).toBeNull();
      expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    });

    it('sends the invite when the phase is updated with nothing else to save', async () => {
      renderPage('a1b2c3d4');
      openPeople('Reviewers');
      fireEvent.click(screen.getByRole('button', { name: 'Added 1' }));

      expect(isDisabled()).toBe(false);
      expect(screen.getByText('1 invite not sent yet')).toBeTruthy();
      const update = updateButton();
      fireEvent.click(update);

      expect(query.saves).toEqual([]);
      expect(sends()).toEqual([
        { name: 'send', input: { phaseId: 'row-review' } },
      ]);
      // A second click while the first is in flight sends nothing more.
      fireEvent.click(update);
      expect(sends()).toHaveLength(1);

      await settleWrites();

      expect(toast.success).toHaveBeenCalledWith('Sent 1 invite');
      expect(row(1).getByText('Invited')).toBeTruthy();
      expect(isDisabled()).toBe(true);
      expect(
        screen.queryByText('Invites will send when you update'),
      ).toBeNull();
      // The filter of the people who waited has nobody left, so the list shows everyone.
      expect(screen.queryByRole('button', { name: /^Added/ })).toBeNull();
      expect(
        screen
          .getByRole('button', { name: 'All 2' })
          .getAttribute('aria-pressed'),
      ).toBe('true');
    });

    it('saves the phase first and sends the invite once the save has landed', async () => {
      renderPage('a1b2c3d4');
      rename('Review', 'Panel review');

      fireEvent.click(updateButton());

      expect(query.saves).toHaveLength(1);
      expect(sends()).toEqual([]);

      await act(async () => query.saves[0]?.onSuccess());

      expect(sends()).toHaveLength(1);
      // The save still returns to the overview; the send does not wait on the page.
      expect(navigation.push).toHaveBeenCalledTimes(1);
    });

    it('stays on the phase when only invites are sent', async () => {
      renderPage('a1b2c3d4');

      fireEvent.click(updateButton());
      await settleWrites();

      expect(sends()).toHaveLength(1);
      expect(navigation.push).not.toHaveBeenCalled();
    });

    it('sends no invite from a vote whose saved setup needs attention, and says why', () => {
      query.invitees['row-vote'] = [invitee('alan@example.org', 'added')];
      query.phases = [
        inviteOnlyReview,
        {
          ...vote,
          inviteOnly: true,
          rules: { voting: { submit: true, maxVotesPerMember: 2.5 } },
        },
      ];
      renderPage('e5f6a7b8');

      expect(isDisabled()).toBe(false);
      fireEvent.click(updateButton());

      expect(sends()).toEqual([]);
      expect(query.saves).toEqual([]);
      expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
        id: 'phase-save-blocked',
      });
      const votes = screen.getByRole('textbox', { name: 'Votes per person' });
      expect(votes.getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(votes);
    });

    it('still sends the invite once the phase is opened to everyone', async () => {
      query.phases = [openReview, vote];
      renderPage('a1b2c3d4');

      expect(screen.getByText('1 invite not sent yet')).toBeTruthy();
      fireEvent.click(updateButton());
      await settleWrites();

      expect(sends()).toHaveLength(1);
    });

    it('sends after a save made before the count of waiting invites was read', async () => {
      query.listError = new Error('list failed');
      renderPage('a1b2c3d4');
      rename('Review', 'Panel review');

      fireEvent.click(updateButton());
      await act(async () => query.saves[0]?.onSuccess());

      expect(sends()).toHaveLength(1);
    });

    it('sends no invite when the save of the phase fails', async () => {
      renderPage('a1b2c3d4');
      rename('Review', 'Panel review');

      fireEvent.click(updateButton());
      await act(async () => query.saves[0]?.onFailure());

      expect(sends()).toEqual([]);
      expect(isDisabled()).toBe(false);
    });

    it('says the invites were not sent and keeps the update on offer', async () => {
      query.failing = ['send'];
      renderPage('a1b2c3d4');

      fireEvent.click(updateButton());
      await settleWrites();

      expect(toast.error).toHaveBeenCalledWith(
        'The invites were not sent. Try again.',
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(isDisabled()).toBe(false);
    });

    it('offers no update for the people added to a draft', () => {
      query.status = 'draft';
      query.currentStateId = null;
      renderPage('a1b2c3d4');

      expect(
        screen
          .getByRole('button', { name: 'Save' })
          .matches('[aria-disabled="true"]'),
      ).toBe(true);
    });
  });

  describe('after a change of the invite list', () => {
    const updateButton = () => screen.getByRole('button', { name: 'Update' });
    const isDisabled = () => updateButton().matches('[aria-disabled="true"]');
    const removeGrace = async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Actions for grace@example.org' }),
      );
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
      await settleWrites();
    };

    it('asks for a save of a live phase, and the save clears it', async () => {
      seedInvitees('row-vote');
      query.status = 'published';
      query.currentStateId = 'vote';
      query.phases = [inviteOnlyVote];
      renderPage('e5f6a7b8');
      openPeople('Voters');
      expect(isDisabled()).toBe(true);

      await removeGrace();

      expect(isDisabled()).toBe(false);
      expect(screen.getByText('Unsaved changes')).toBeTruthy();
      fireEvent.click(updateButton());
      await settleWrites();

      expect(query.writes.map((write) => write.name)).toEqual([
        'remove',
        'send',
      ]);
      expect(isDisabled()).toBe(true);
    });

    it('asks for a save while the process is a draft too', async () => {
      seedInvitees('row-vote');
      query.phases = [inviteOnlyVote];
      renderPage('e5f6a7b8');
      openPeople('Voters');
      const saveButton = () => screen.getByRole('button', { name: 'Save' });
      expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);

      await removeGrace();

      expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
      fireEvent.click(saveButton());
      await settleWrites();

      expect(query.saves).toEqual([]);
      expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
    });

    it('asks before Back leaves the change of a live phase unsaved', async () => {
      seedInvitees('row-vote');
      query.status = 'published';
      query.currentStateId = 'vote';
      query.phases = [inviteOnlyVote];
      renderPage('e5f6a7b8');
      openPeople('Voters');

      await removeGrace();
      fireEvent.click(screen.getByRole('link', { name: 'Back' }));

      expect(
        screen.getByRole('alertdialog', { name: 'Discard your changes?' }),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(navigation.push).not.toHaveBeenCalled();
      expect(isDisabled()).toBe(false);
    });

    it('stops asking for a save of a draft once the change is discarded', async () => {
      seedInvitees('row-vote');
      query.phases = [inviteOnlyVote];
      const { unmount } = renderPage('e5f6a7b8');
      openPeople('Voters');

      await removeGrace();
      fireEvent.click(screen.getByRole('link', { name: 'Back' }));
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

      expect(navigation.push).toHaveBeenCalledWith(
        expect.stringMatching(/\/decisions\/community-fund$/),
      );
      unmount();
      renderPage('e5f6a7b8');
      expect(
        screen
          .getByRole('button', { name: 'Save' })
          .matches('[aria-disabled="true"]'),
      ).toBe(true);
    });

    it('goes Back without asking once the change is saved', async () => {
      seedInvitees('row-vote');
      query.phases = [inviteOnlyVote];
      renderPage('e5f6a7b8');
      openPeople('Voters');

      await removeGrace();
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await settleWrites();
      fireEvent.click(screen.getByRole('link', { name: 'Back' }));

      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    it('goes Back without asking when invites wait from an earlier visit', () => {
      query.invitees['row-vote'] = [invitee('alan@example.org', 'added')];
      query.status = 'published';
      query.currentStateId = 'vote';
      query.phases = [inviteOnlyVote];
      renderPage('e5f6a7b8');

      expect(isDisabled()).toBe(false);
      fireEvent.click(screen.getByRole('link', { name: 'Back' }));

      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });

  it('offers to resend only to someone invited who has not joined', async () => {
    seedInvitees('row-vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    expect(
      screen.queryByRole('menuitem', { name: 'Resend invite' }),
    ).toBeNull();
    await userEvent.keyboard('{Escape}');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));

    expect(query.writes).toEqual([
      {
        name: 'resend',
        input: { phaseId: 'row-vote', email: 'alan@example.org' },
      },
    ]);
    expect(toast.success).not.toHaveBeenCalled();

    await settleWrites();

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toastText(toast.success)).toBe(
      'The invite to alan@example.org was sent again.',
    );
  });

  it('sends one resend when it is asked for again before the server answers', async () => {
    seedInvitees('row-vote');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    const actions = () =>
      screen.getByRole('button', { name: 'Actions for alan@example.org' });

    fireEvent.click(actions());
    const resend = screen.getByRole('menuitem', { name: 'Resend invite' });
    fireEvent.click(resend);
    // The first click closes the menu; a second one that still lands is ignored.
    fireEvent.click(resend);
    fireEvent.click(actions());

    expect(
      screen
        .getByRole('menuitem', { name: 'Resend invite' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));
    expect(query.writes).toHaveLength(1);

    await settleWrites();

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole('menuitem', { name: 'Resend invite' })
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
  });

  it('says a resend failed and claims nothing was sent', async () => {
    seedInvitees('row-vote');
    query.failing = ['resend'];
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Resend invite' }));
    await settleWrites();

    expect(toast.error).toHaveBeenCalledWith(
      'The invite was not sent. Try again.',
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('offers no resend while the process is a draft', () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );

    expect(
      screen.queryByRole('menuitem', { name: 'Resend invite' }),
    ).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
  });

  it('removes someone from the list once the server has, and says so', async () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(query.writes).toEqual([
      {
        name: 'remove',
        input: { phaseId: 'row-vote', email: 'grace@example.org' },
      },
    ]);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(
      screen
        .getByRole('button', { name: 'Actions for grace@example.org' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      screen.queryByText('was removed from the list.', { exact: false }),
    ).toBeNull();

    await settleWrites();

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('list').textContent).not.toContain('grace');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Add voters' }),
      ),
    );
    expect(
      screen.getByText('was removed from the list.', { exact: false }),
    ).toBeTruthy();
  });

  it('moves focus off a removed row before the cache renders the list without it', async () => {
    seedInvitees('row-vote');
    query.cacheWriteDelay = 50;
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    const actions = screen.getByRole('button', {
      name: 'Actions for grace@example.org',
    });
    const addPeople = screen.getByRole('button', { name: 'Add voters' });

    fireEvent.click(actions);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(document.activeElement).toBe(actions));
    await settleWrites();

    // The row is still on the page: focus must not wait for it to leave, or it drops to the body.
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(document.activeElement).toBe(addPeople);

    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(2),
    );
    expect(document.activeElement).toBe(addPeople);
  });

  it('moves focus to the invite button when a removal ends before the menu has given focus back', async () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    const actions = screen.getByRole('button', {
      name: 'Actions for grace@example.org',
    });
    const addPeople = screen.getByRole('button', { name: 'Add voters' });

    fireEvent.click(actions);
    const removeItem = screen.getByRole('menuitem', { name: 'Remove' });
    // A browser has focus on the item that is picked; a click in jsdom moves none.
    act(() => removeItem.focus());

    // jsdom plays no animations, so the menu would unmount at once. A browser keeps it, and
    // focus inside it, for as long as its exit animation runs.
    let endExitAnimation = () => {};
    const exitAnimation = new Promise<void>((resolve) => {
      endExitAnimation = resolve;
    });
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [{ finished: exitAnimation }],
    });
    try {
      fireEvent.click(removeItem);

      // The menu is in a portal, so focus is outside the row and not on its trigger yet.
      expect(document.activeElement).toBe(removeItem);
      expect(actions.closest('li')?.contains(removeItem)).toBe(false);
      await settleWrites();

      expect(document.activeElement).toBe(addPeople);

      await act(async () => endExitAnimation());
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    } finally {
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
    }

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // The closed menu must not take focus back to the trigger of a row that has left.
    expect(document.activeElement).toBe(addPeople);
  });

  it('keeps focus on the invite button once the last invitee is removed', async () => {
    query.invitees['row-vote'] = [invitee('alan@example.org', 'invited')];
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for alan@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await settleWrites();

    expect(screen.getByText('No voters yet')).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Add voters' }),
      ),
    );
  });

  it('keeps someone on the list and says so when the removal fails', async () => {
    seedInvitees('row-vote');
    query.failing = ['remove'];
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Actions for grace@example.org' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    const actions = () =>
      screen.getByRole('button', { name: 'Actions for grace@example.org' });

    // A natively disabled button drops focus in a browser; jsdom would keep it and hide that.
    expect(actions().hasAttribute('disabled')).toBe(false);
    expect(actions().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(actions());
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(actions()));

    await settleWrites();

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(
      screen.queryByText('was removed from the list.', { exact: false }),
    ).toBeNull();
    expect(actions().getAttribute('aria-disabled')).not.toBe('true');
    expect(document.activeElement).toBe(actions());
  });

  it('removes two people asked for in quick succession, sends each once and says so for both', async () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');
    const actions = (email: string) =>
      screen.getByRole('button', { name: `Actions for ${email}` });
    const status = () =>
      screen.getByText('was removed from the list.', { exact: false });

    fireEvent.click(actions('grace@example.org'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(actions('alan@example.org'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));

    expect(actions('grace@example.org').getAttribute('aria-disabled')).toBe(
      'true',
    );
    expect(actions('alan@example.org').getAttribute('aria-disabled')).toBe(
      'true',
    );
    // A row waiting for the server opens no menu to remove it again.
    fireEvent.click(actions('grace@example.org'));
    expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
    expect(query.writes.map((write) => write.input)).toEqual([
      { phaseId: 'row-vote', email: 'grace@example.org' },
      { phaseId: 'row-vote', email: 'alan@example.org' },
    ]);

    const [answerFirst, answerSecond] = server.unanswered.splice(0);
    await act(async () => answerFirst?.());

    expect(status().textContent).toBe(
      'grace@example.org was removed from the list.',
    );
    const firstAnnouncement = status();

    await act(async () => answerSecond?.());

    expect(status().textContent).toBe(
      'alan@example.org was removed from the list.',
    );
    // A new node each time, so a screen reader reads a status that repeats the last one.
    expect(status()).not.toBe(firstAnnouncement);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Add voters' }),
      ),
    );
  });

  it('reads the list to a screen reader only through its status line', () => {
    seedInvitees('row-vote');
    query.phases = [inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    const list = screen.getByRole('list');
    const group = screen.getByRole('group', { name: 'Voters' });

    expect(group.contains(list)).toBe(true);
    expect(list.closest('[aria-live]')).toBeNull();
    expect(group.getAttribute('tabindex')).toBe('-1');
  });

  it('copies another phase’s invitees, skipping anyone already here', async () => {
    seedInvitees('row-review');
    query.invitees['row-vote'] = [invitee('ada@example.org', 'joined')];
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(query.countReads).not.toContain('row-review');
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Copy from another phase',
    });
    expect(within(dialog).getByText('3 people')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /Review/ }));

    expect(query.writes).toEqual([
      {
        name: 'copy',
        input: { phaseId: 'row-vote', sourcePhaseId: 'row-review' },
      },
    ]);
    expect(
      screen.queryByText('people added from', { exact: false }),
    ).toBeNull();

    await settleWrites();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(row(0).getByText('ada@example.org')).toBeTruthy();
    expect(row(1).getByText('grace@example.org')).toBeTruthy();
    expect(row(2).getByText('alan@example.org')).toBeTruthy();
    expect(row(2).getByText('Added')).toBeTruthy();
    expect(
      screen.getByText('2 people added from', { exact: false }),
    ).toBeTruthy();
  });

  it('leaves the invite dialog open when a copy ends after the admin has moved on to it', async () => {
    seedInvitees('row-review');
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /Review/,
      }),
    );
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Add voters' }));
    expect(screen.getByRole('dialog', { name: 'Add voters' })).toBeTruthy();

    await settleWrites();

    expect(screen.getByRole('dialog', { name: 'Add voters' })).toBeTruthy();
    expect(
      screen.getByText('3 people added from', { exact: false }),
    ).toBeTruthy();
  });

  it('keeps the copy dialog open and says so when the copy fails', async () => {
    seedInvitees('row-review');
    query.failing = ['copy'];
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const source = () =>
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /Review/,
      });
    source().focus();
    fireEvent.click(source());

    // A natively disabled button drops focus out of the dialog in a browser; jsdom would keep it and hide that.
    expect(source().hasAttribute('disabled')).toBe(false);
    expect(source().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(source());
    fireEvent.click(source());
    expect(query.writes).toHaveLength(1);

    await settleWrites();

    expect(toast.error).toHaveBeenCalledWith('Your change was not saved.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('No voters yet')).toBeTruthy();
    expect(source().getAttribute('aria-disabled')).not.toBe('true');
    expect(document.activeElement).toBe(source());
  });

  it('counts only the invite list of a phase to copy from, not its participants', () => {
    query.invitees['row-review'] = [
      invitee('alan@example.org', 'invited'),
      participant('ada@example.org', 'Ada Lovelace'),
      participant('grace@example.org'),
    ];
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const source = within(screen.getByRole('dialog')).getByRole('button', {
      name: /Review/,
    });

    expect(within(source).getByText('1 person')).toBeTruthy();
  });

  it('offers nothing to copy from a phase that has participants and nobody on its list', () => {
    query.invitees['row-review'] = [
      participant('ada@example.org', 'Ada Lovelace'),
    ];
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const source = within(screen.getByRole('dialog')).getByRole('button', {
      name: /Review/,
    });

    expect(within(source).getByText('0 people')).toBeTruthy();
    expect(source.hasAttribute('disabled')).toBe(true);
  });

  it('offers no copy from a phase that is not invite only', () => {
    seedInvitees('row-review');
    query.phases = [openReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    expect(screen.getByRole('button', { name: 'Add voters' })).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Copy from another phase' }),
    ).toBeNull();
  });

  it('offers nothing to copy from an invite-only phase with nobody on its list', () => {
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('e5f6a7b8');
    openPeople('Voters');

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy from another phase' }),
    );
    const source = within(screen.getByRole('dialog')).getByRole('button', {
      name: /Review/,
    });

    expect(within(source).getByText('0 people')).toBeTruthy();
    expect(source.hasAttribute('disabled')).toBe(true);
  });

  it('offers no way to change the list of a phase the live process has left', () => {
    seedInvitees('row-review');
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [inviteOnlyReview, inviteOnlyVote];
    renderPage('a1b2c3d4');
    openPeople('Reviewers');

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: /^Add (participants|reviewers|voters)$/,
      }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Copy from another phase' }),
    ).toBeNull();
  });

  it('keeps invite only to the phase it was set on', async () => {
    query.phases = [openReview, openVote];
    renderPage('e5f6a7b8');
    fireEvent.click(inviteOnlySwitch());
    await settleWrites();
    cleanup();

    renderPage('a1b2c3d4');

    expect(inviteOnlySwitch().getAttribute('aria-checked')).toBe('false');
  });
});

const dateButton = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}`) });

const day = (date: string) => {
  const button = document.querySelector(`[data-day="${date}"] button`);
  if (!(button instanceof HTMLElement)) {
    throw new Error(`No calendar day ${date}`);
  }
  return button;
};

describe('ProcessAdminPhasePage rubric', () => {
  const addField = (type: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    fireEvent.click(screen.getByRole('menuitem', { name: type }));
  };
  const fieldName = () => screen.getByRole('textbox', { name: 'Field name' });
  const expandField = (label: string) =>
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(`^${label}`) }),
    );

  beforeEach(() => {
    // jsdom lays nothing out, so it has no scrolling to do.
    Element.prototype.scrollIntoView = vi.fn();
  });
  const rows = () =>
    within(screen.getByRole('list', { name: 'Review form fields' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it('adds a field of the chosen type to a review phase and saves it with the phase', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(screen.getByText('No fields yet')).toBeTruthy();

    addField('Yes / No');
    fireEvent.change(fieldName(), { target: { value: 'Eligible?' } });
    fireEvent.click(saveButton());

    expect(
      getCriteria(savedRubric()).map(({ label, criterionType, required }) => ({
        label,
        criterionType,
        required,
      })),
    ).toEqual([
      { label: 'Eligible?', criterionType: 'yes_no', required: true },
    ]);
  });

  it('puts focus in the name of a field just added', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    addField('Rating scale');

    expect(document.activeElement).toBe(fieldName());
  });

  it('caps a field description at 250 characters', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Add description' }));
    const description = screen.getByRole('textbox', { name: 'Description' });

    expect(description.getAttribute('maxLength')).toBe('250');
    expect(screen.getByText('0/250')).toBeTruthy();
  });

  it('starts with no fields when the phase has no review form of its own', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    expect(
      screen.queryByRole('list', { name: 'Review form fields' }),
    ).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a field' })).toBeTruthy();
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(true);
  });

  it('removes a field', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Clarity' }));
    fireEvent.click(saveButton());

    expect(getCriteria(savedRubric()).map(({ id }) => id)).toEqual(['impact']);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
  });

  it('keeps the overall recommendation last when a field is added', () => {
    query.phases = [{ ...review, reviewFormSchema: withRecommendation }];
    renderPage('a1b2c3d4');

    addField('Text');
    fireEvent.change(fieldName(), { target: { value: 'Anything else?' } });
    fireEvent.click(saveButton());

    expect(savedRubric()['x-field-order']?.at(-1)).toBe(
      OVERALL_RECOMMENDATION_KEY,
    );
    expect(getCriteria(savedRubric())).toHaveLength(3);
  });

  it('saves an edited field and leaves the others as they were', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: 'Is it clear?' } });
    fireEvent.click(saveButton());

    expect(
      getCriteria(savedRubric()).map(({ id, label }) => ({ id, label })),
    ).toEqual([
      { id: 'clarity', label: 'Is it clear?' },
      { id: 'impact', label: 'Impact' },
    ]);
  });

  it('keeps what both ends of a rating mean when its scale changes', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: updateScoreLabel(
          updateScoreLabel(clarityRubric, 'clarity', 1, 'Unclear'),
          'clarity',
          5,
          'Crystal clear',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('radio', { name: '1–7' }));

    expect(screen.getByRole('textbox', { name: '7 means' })).toHaveProperty(
      'value',
      'Crystal clear',
    );
    fireEvent.click(saveButton());
    expect(getCriterion(savedRubric(), 'clarity')).toMatchObject({
      maxPoints: 7,
      scoreLabels: ['Unclear', '', '', '', '', '', 'Crystal clear'],
    });
  });

  it('brings back a rating scale when a field switches away and back', async () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: updateScoreLabel(
          setRatingMaximum(clarityRubric, 'clarity', 7),
          'clarity',
          7,
          'Crystal clear',
        ),
      },
    ];
    renderPage('a1b2c3d4');
    const user = userEvent.setup();
    const scoreWith = async (type: string) => {
      await user.click(screen.getByRole('combobox', { name: 'Scored by' }));
      await user.click(await screen.findByRole('option', { name: type }));
    };

    expandField('Clarity');
    await scoreWith('Yes / No');
    expect(screen.queryByRole('radio', { name: '1–7' })).toBeNull();

    await scoreWith('Rating scale');
    expect(
      screen.getByRole('radio', { name: '1–7' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByRole('textbox', { name: '7 means' })).toHaveProperty(
      'value',
      'Crystal clear',
    );
  });

  it('keeps every saved score label when a rating is resized and returned to its saved scale', () => {
    const labels = ['Unclear', 'Vague', 'Fair', 'Clear', 'Crystal clear'];
    query.phases = [
      {
        ...review,
        reviewFormSchema: labels.reduce(
          (template, label, index) =>
            updateScoreLabel(template, 'clarity', index + 1, label),
          clarityRubric,
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: 'Is it clear?' } });
    fireEvent.click(screen.getByRole('radio', { name: '1–3' }));
    fireEvent.click(screen.getByRole('radio', { name: '1–5' }));
    fireEvent.click(saveButton());

    expect(getCriterion(savedRubric(), 'clarity')).toMatchObject({
      label: 'Is it clear?',
      maxPoints: 5,
      scoreLabels: labels,
    });
  });

  it('brings back the saved rating scale when a field switched away on an earlier visit switches back', async () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: updateScoreLabel(
          updateScoreLabel(
            setRatingMaximum(clarityRubric, 'clarity', 7),
            'clarity',
            1,
            'Unclear',
          ),
          'clarity',
          7,
          'Crystal clear',
        ),
      },
    ];
    const { unmount } = renderPage('a1b2c3d4');
    const user = userEvent.setup();
    const scoreWith = async (type: string) => {
      await user.click(screen.getByRole('combobox', { name: 'Scored by' }));
      await user.click(await screen.findByRole('option', { name: type }));
    };

    expandField('Clarity');
    await scoreWith('Text');
    unmount();
    renderPage('a1b2c3d4');
    expandField('Clarity');
    expect(screen.queryByRole('radio', { name: '1–7' })).toBeNull();

    await scoreWith('Rating scale');
    expect(
      screen.getByRole('radio', { name: '1–7' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByRole('textbox', { name: '1 means' })).toHaveProperty(
      'value',
      'Unclear',
    );
    expect(screen.getByRole('textbox', { name: '7 means' })).toHaveProperty(
      'value',
      'Crystal clear',
    );
  });

  it("moves focus to the empty form's Add a field after the only field is deleted", () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: addCriterion(
          createEmptyReviewFormSchema(),
          'clarity',
          'scored',
          'Clarity',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Clarity' }));

    expect(screen.getByText('No fields yet')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
  });

  it('says under its choices that a review choice is empty once Save is pressed, and focuses it', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: addCriterion(
          createEmptyReviewFormSchema(),
          'fit',
          'single_select',
          'Fit',
          ['Strong', ' '],
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Fit');
    fireEvent.change(fieldName(), { target: { value: 'Good fit?' } });
    expect(screen.queryByText('Options cannot be empty')).toBeNull();
    fireEvent.click(saveButton());

    const empty = screen.getByRole('textbox', { name: 'Option 2' });
    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
    expect(document.activeElement).toBe(empty);
    expect(empty.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(empty)).toBe('Options cannot be empty');
  });

  it('saves a field marked required in its settings', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(
      screen.getByRole('button', { name: 'Settings for Clarity' }),
    );
    fireEvent.click(screen.getByRole('switch', { name: 'Required' }));
    fireEvent.click(saveButton());

    expect(getCriterion(savedRubric(), 'clarity')?.required).toBe(true);
  });

  it('blocks the save while a field has no name, and says why under the name once Save is pressed', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: ' ' } });
    fireEvent.blur(fieldName());

    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
    expect(screen.queryByText('Criterion label is required')).toBeNull();

    fireEvent.click(saveButton());
    expect(query.saves).toEqual([]);
    expect(fieldName().getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(
        fieldName().getAttribute('aria-describedby') ?? '',
      )?.textContent,
    ).toBe('Criterion label is required');
  });

  it('shows the error of a saved field with no name once a save is tried', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: addCriterion(
          clarityRubric,
          'unnamed',
          'long_text',
          '',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Impact');
    fireEvent.change(fieldName(), {
      target: { value: 'Is the impact clear?' },
    });
    expect(screen.queryByText('Criterion label is required')).toBeNull();
    fireEvent.click(saveButton());

    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });
    expect(screen.getByText('Criterion label is required')).toBeTruthy();
  });

  it('still offers a saved rating scale after another is picked and the field is reopened', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: setRatingMaximum(clarityRubric, 'clarity', 6),
      },
    ];
    renderPage('a1b2c3d4');

    expandField('Clarity');
    fireEvent.click(screen.getByRole('radio', { name: '1–5' }));
    expandField('Clarity');
    expandField('Clarity');

    expect(screen.getByRole('radio', { name: '1–6' })).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: '1–5' }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('offers each field of a phase that can change a handle to reorder it', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    expect(
      screen.getByRole('button', { name: 'Drag to reorder Clarity' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Drag to reorder Impact' }),
    ).toBeTruthy();
  });

  it('saves a rename beside an untouched rubric that is already invalid', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: addCriterion(
          createEmptyReviewFormSchema(),
          'clarity',
          'scored',
          '',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    rename('Review', 'Shortlist');
    fireEvent.click(saveButton());

    expect(query.saves.map((save) => save.input)).toEqual([
      { phaseId: 'row-review', name: 'Shortlist' },
    ]);
  });

  it('says a past phase had no fields without asking for one', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [review, vote];
    renderPage('a1b2c3d4');

    expect(
      screen.getByText('Reviewers in this phase had no fields to answer.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Rubric from a previous process',
      }),
    ).toBeNull();
  });

  const otherProcess = ({
    id,
    name,
    admin,
    reviewFormSchema = clarityRubric,
  }: {
    id: string;
    name: string;
    admin: boolean;
    reviewFormSchema?: FormJsonSchema;
  }): RubricSourceDecision => ({
    name,
    processInstance: {
      id,
      access: { admin },
      instanceData: {
        phases: [{ phaseId: 'shortlist', name: 'Shortlist', reviewFormSchema }],
      },
    },
  });
  const openReuse = () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Rubric from a previous process' }),
    );
    return screen.getByRole('dialog');
  };

  it('starts an empty form from one built for another process', () => {
    query.decisions = [
      otherProcess({ id: 'instance-1', name: 'Community Fund', admin: true }),
      otherProcess({ id: 'instance-2', name: 'Arts Fund', admin: true }),
      otherProcess({
        id: 'instance-3',
        name: 'Someone Else’s Fund',
        admin: false,
      }),
    ];
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Rubric from a previous process' }),
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status').textContent).toBe(
      '1 review form to choose from',
    );
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent)
        .filter((text) => text?.includes('Fund')),
    ).toEqual(['Arts FundShortlist2 fields']);
    fireEvent.click(within(dialog).getByRole('button', { name: /Arts Fund/ }));

    expect(rows()).toEqual([
      expect.stringContaining('Clarity'),
      expect.stringContaining('Impact'),
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Add a field' }),
    );
    fireEvent.click(saveButton());
    expect(getCriteria(savedRubric()).map(({ id }) => id)).toEqual([
      'clarity',
      'impact',
    ]);
  });

  it('announces the choices in a status mounted before they load', async () => {
    let finishLoading = () => {};
    query.decisionsLoading = new Promise<void>((resolve) => {
      finishLoading = () => {
        query.decisionsLoading = null;
        resolve();
      };
    });
    query.decisions = [
      otherProcess({ id: 'instance-2', name: 'Arts Fund', admin: true }),
    ];
    query.phases = [review];
    renderPage('a1b2c3d4');

    const dialog = openReuse();
    const status = within(dialog).getByRole('status');
    expect(status.textContent).toBe('');

    await act(async () => finishLoading());

    expect(within(dialog).getByRole('status')).toBe(status);
    expect(status.textContent).toBe('1 review form to choose from');
  });

  it('says in the same status when the other processes fail to load', () => {
    query.decisionsError = new server.ServerError(500);
    query.phases = [review];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPage('a1b2c3d4');

    const dialog = openReuse();

    expect(within(dialog).getByRole('status').textContent).toBe(
      "Couldn't load your other processes. Try again later.",
    );
  });

  it('keeps the recommendation last in a form started from another process', () => {
    query.decisions = [
      otherProcess({
        id: 'instance-2',
        name: 'Arts Fund',
        admin: true,
        reviewFormSchema: {
          ...withRecommendation,
          'x-field-order': [OVERALL_RECOMMENDATION_KEY, 'clarity', 'impact'],
        },
      }),
    ];
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      within(openReuse()).getByRole('button', { name: /Arts Fund/ }),
    );
    fireEvent.click(saveButton());

    expect(savedRubric()['x-field-order']).toEqual([
      'clarity',
      'impact',
      OVERALL_RECOMMENDATION_KEY,
    ]);
  });

  it('says when no other process has a form to start from', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(
      screen.getByRole('button', { name: 'Rubric from a previous process' }),
    );

    expect(
      within(screen.getByRole('dialog')).getByText(
        'None of the other processes you manage has a review form yet.',
      ),
    ).toBeTruthy();
  });

  it('adds the recommendation from the menu, named and pinned after the fields', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    addField('Recommendation');

    expect(document.activeElement).toBe(fieldName());
    expect(fieldName()).toHaveProperty('value', 'Overall Recommendation');
    expect(screen.queryByRole('combobox', { name: 'Scored by' })).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'Drag to reorder Overall Recommendation',
      }),
    ).toBeNull();

    fireEvent.click(saveButton());
    expect(savedRubric()['x-field-order']).toEqual([
      'clarity',
      'impact',
      OVERALL_RECOMMENDATION_KEY,
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Add a field' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Recommendation' }),
    ).toBeNull();
  });

  it('offers the recommendation from an empty form', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    addField('Recommendation');

    expect(screen.queryByText('No fields yet')).toBeNull();
    expect(fieldName()).toHaveProperty('value', 'Overall Recommendation');
  });

  it('renames the recommendation and blocks the save while it has no name', () => {
    query.phases = [{ ...review, reviewFormSchema: withRecommendation }];
    renderPage('a1b2c3d4');

    expandField('Overall Recommendation');
    fireEvent.change(fieldName(), { target: { value: ' ' } });
    expect(fieldName().getAttribute('placeholder')).toBeNull();
    fireEvent.click(saveButton());
    expect(query.saves).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith('1 field needs attention', {
      id: 'phase-save-blocked',
    });

    fireEvent.change(fieldName(), { target: { value: 'Fund it?' } });
    fireEvent.click(saveButton());
    expect(getCriterion(savedRubric(), OVERALL_RECOMMENDATION_KEY)?.label).toBe(
      'Fund it?',
    );
    expect(savedRubric()['x-field-order']?.at(-1)).toBe(
      OVERALL_RECOMMENDATION_KEY,
    );
  });

  it('deletes the recommendation', () => {
    query.phases = [{ ...review, reviewFormSchema: withRecommendation }];
    renderPage('a1b2c3d4');

    expandField('Overall Recommendation');
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete Overall Recommendation' }),
    );
    fireEvent.click(saveButton());

    expect(
      savedRubric().properties?.[OVERALL_RECOMMENDATION_KEY],
    ).toBeUndefined();
    expect(savedRubric()['x-field-order']).toEqual(['clarity', 'impact']);
  });

  it('previews the unsaved form as a reviewer sees it, without saving what is tried', () => {
    query.phases = [{ ...review, reviewFormSchema: withRecommendation }];
    renderPage('a1b2c3d4');
    const draftKey = `${SLUG}:row-review`;
    const note = () => document.querySelector('[aria-live="polite"]');

    expandField('Clarity');
    fireEvent.change(fieldName(), { target: { value: 'Is it clear?' } });
    const draft = usePhaseDraftStore.getState().drafts[draftKey];
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog', { name: 'Review form preview' });

    expect(
      within(dialog)
        .getAllByRole('heading', { level: 4 })
        .map((heading) => heading.textContent),
    ).toEqual([
      expect.stringContaining('Is it clear?'),
      expect.stringContaining('Impact'),
      expect.stringContaining('Overall Recommendation'),
    ]);

    fireEvent.click(within(dialog).getByRole('switch'));
    const [firstRecommendation] = within(dialog).getAllByRole('radio');
    if (firstRecommendation) {
      fireEvent.click(firstRecommendation);
    }
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(usePhaseDraftStore.getState().drafts[draftKey]).toBe(draft);
    expect(note()?.textContent).toBe('Unsaved changes');
    expect(saveButton().matches('[aria-disabled="true"]')).toBe(false);
  });

  it('previews the feedback to the author when reviewers can give it', () => {
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog', { name: 'Review form preview' });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Feedback to author' }),
    );

    expect(
      within(dialog).getByRole('textbox', { name: 'Feedback to Author' }),
    ).toBeTruthy();
  });

  it('previews no feedback to the author when reviewers cannot give it', () => {
    query.phases = [
      {
        ...review,
        rules: { reviews: { submit: true, anonymousFeedback: false } },
        reviewFormSchema: clarityRubric,
      },
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog', { name: 'Review form preview' });

    expect(
      within(dialog).queryByRole('button', { name: 'Feedback to author' }),
    ).toBeNull();
  });

  it('previews a field with no name as an untitled field', () => {
    query.phases = [
      {
        ...review,
        reviewFormSchema: addCriterion(
          createEmptyReviewFormSchema(),
          'eligible',
          'yes_no',
          '',
        ),
      },
    ];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = screen.getByRole('dialog', { name: 'Review form preview' });

    expect(
      within(dialog).getByRole('switch', { name: /^Untitled field/ }),
    ).toBeTruthy();
  });

  it('previews an empty form with a note instead of fields', () => {
    query.phases = [review];
    renderPage('a1b2c3d4');

    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));

    expect(
      within(screen.getByRole('dialog')).getByText(
        'Reviewers have nothing to answer until you add one.',
      ),
    ).toBeTruthy();
  });

  describe('confirming a review form change on the current phase', () => {
    const updateButton = () => screen.getByRole('button', { name: 'Update' });
    const launchWithReviews = (submittedCounts: number[]) => {
      query.status = 'published';
      query.currentStateId = 'review';
      query.submittedCounts = submittedCounts;
      query.phases = [{ ...review, reviewFormSchema: clarityRubric }, vote];
    };
    const renameClarity = () => {
      expandField('Clarity');
      fireEvent.change(fieldName(), { target: { value: 'Is it clear?' } });
    };
    const savedLabels = () =>
      getCriteria(savedRubric()).map(({ label }) => label);

    it('asks before a review form with submitted reviews changes, then saves on confirm', async () => {
      launchWithReviews([0, 2]);
      renderPage('a1b2c3d4');

      renameClarity();
      const update = updateButton();
      fireEvent.click(update);

      const dialog = screen.getByRole('alertdialog', {
        name: "Update this phase's review form?",
      });
      expect(dialog.textContent).toContain(
        'Reviews already submitted in this phase were made against the old review form and may need updating.',
      );
      expect(query.saves).toEqual([]);

      fireEvent.click(
        screen.getByRole('button', { name: 'Update review form' }),
      );

      expect(savedLabels()).toEqual(['Is it clear?', 'Impact']);
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(update));
    });

    it('asks while the count of submitted reviews is unknown', () => {
      launchWithReviews([]);
      query.isSubmittedCountUnknown = true;
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(updateButton());

      expect(screen.getByRole('alertdialog')).toBeTruthy();
      expect(query.saves).toEqual([]);
    });

    it('keeps the edit unsaved and returns to Update on cancel', async () => {
      launchWithReviews([1]);
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(updateButton());
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(query.saves).toEqual([]);
      await waitFor(() => expect(document.activeElement).toBe(updateButton()));
      expect(screen.getByText('Unsaved changes')).toBeTruthy();
      expect(fieldName()).toHaveProperty('value', 'Is it clear?');
    });

    it.each(['fetching', 'error'] as const)(
      'asks while a cached count of none is %s on refresh',
      (refresh) => {
        launchWithReviews([0]);
        query.submittedCountRefresh = refresh;
        renderPage('a1b2c3d4');

        renameClarity();
        fireEvent.click(updateButton());

        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(query.saves).toEqual([]);
      },
    );

    it('keeps the dialog open when the count settles on none, and saves on confirm', () => {
      launchWithReviews([0]);
      query.isSubmittedCountUnknown = true;
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(updateButton());
      query.isSubmittedCountUnknown = false;
      act(() => server.changed());

      expect(
        screen.getByRole('alertdialog', {
          name: "Update this phase's review form?",
        }),
      ).toBeTruthy();
      fireEvent.click(
        screen.getByRole('button', { name: 'Update review form' }),
      );
      expect(savedLabels()).toEqual(['Is it clear?', 'Impact']);
    });

    it('saves without asking while no review has been submitted', () => {
      launchWithReviews([0, 0]);
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(updateButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(savedLabels()).toEqual(['Is it clear?', 'Impact']);
    });

    it('saves a draft decision without asking', () => {
      query.currentStateId = 'review';
      query.submittedCounts = [1];
      query.phases = [{ ...review, reviewFormSchema: clarityRubric }, vote];
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(saveButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(savedLabels()).toEqual(['Is it clear?', 'Impact']);
    });

    it('saves an upcoming review phase without asking', () => {
      launchWithReviews([1]);
      query.currentStateId = 'collect';
      query.phases = [
        { ...collect, id: 'row-collect', slug: 'c0c0c0c0', phaseId: 'collect' },
        { ...review, reviewFormSchema: clarityRubric },
      ];
      renderPage('a1b2c3d4');

      renameClarity();
      fireEvent.click(updateButton());

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(savedLabels()).toEqual(['Is it clear?', 'Impact']);
    });

    it('asks once about both forms when a save changes both', () => {
      launchWithReviews([1]);
      query.phaseForm = form;
      query.phaseFormId = 'form-1';
      usePhaseDraftStore.setState({
        drafts: {
          [`${SLUG}:row-review`]: {
            form: { ...form, required: ['title', 'goal'] },
            rubric: updateCriterionLabel(
              clarityRubric,
              'clarity',
              'Is it clear?',
            ),
          },
        },
      });
      renderPage('a1b2c3d4');

      fireEvent.click(updateButton());

      const [dialog, ...others] = screen.getAllByRole('alertdialog');
      expect(others).toEqual([]);
      expect(dialog?.textContent).toContain(
        'Any proposals already started in this phase will use the changed form.',
      );
      expect(dialog?.textContent).toContain(
        'Reviews already submitted in this phase were made against the old review form and may need updating.',
      );
      expect(
        screen.getByRole('alertdialog', {
          name: "Update this phase's forms?",
        }),
      ).toBe(dialog);

      fireEvent.click(screen.getByRole('button', { name: 'Update forms' }));
      expect(query.saves).toHaveLength(1);
    });
  });

  it('shows a past phase rubric without letting it change', () => {
    query.status = 'published';
    query.currentStateId = 'vote';
    query.phases = [{ ...review, reviewFormSchema: clarityRubric }, vote];
    renderPage('a1b2c3d4');

    expect(screen.getByText('Clarity')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a field' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /^Drag to reorder/ }),
    ).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Field name' })).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Update' })
        .matches('[aria-disabled="true"]'),
    ).toBe(true);
  });
});
