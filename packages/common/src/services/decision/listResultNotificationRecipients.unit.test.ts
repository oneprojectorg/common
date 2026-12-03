import { beforeEach, describe, expect, it, vi } from 'vitest';

// `eq`/`inArray` record (column, value) pairs so the tests can pin which row
// each query addresses.
vi.mock('../user/notificationPreferences', () => ({
  // Pass-through: preference filtering has its own integration tests.
  filterByNotificationPreference: vi.fn(
    async ({ recipients }: { recipients: Array<unknown> }) => recipients,
  ),
}));

vi.mock('@op/db/client', () => {
  const selections: { rows: Array<unknown> } = { rows: [] };
  const transitions: { rows: Array<unknown> } = { rows: [] };
  const nameRows: { rows: Array<unknown> } = { rows: [] };
  const filters: Array<[unknown, unknown]> = [];

  // One builder per `select()`, keyed on the table it reads, so concurrent
  // queries can't hand each other the wrong rows.
  const rowsByTable: Record<string, { rows: Array<unknown> }> = {
    'selections.table': selections,
    'transitions.table': transitions,
    'users.table': nameRows,
  };

  const makeBuilder = () => {
    let table = '';
    const builder = {
      from: vi.fn((source: { __table?: string }) => {
        table = source.__table ?? '';
        return builder;
      }),
      innerJoin: vi.fn(() => builder),
      leftJoin: vi.fn(() => builder),
      where: vi.fn(() => builder),
      orderBy: vi.fn(() => builder),
      limit: vi.fn(() => Promise.resolve(rowsByTable[table]?.rows ?? [])),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(rowsByTable[table]?.rows ?? []).then(resolve),
    };
    return builder;
  };

  return {
    db: {
      query: {
        decisionProcessResults: { findFirst: vi.fn() },
        processInstances: { findFirst: vi.fn() },
        proposals: { findMany: vi.fn() },
      },
      select: vi.fn(() => makeBuilder()),
      __selections: selections,
      __transitions: transitions,
      __names: nameRows,
      __filters: filters,
    },
    inArray: vi.fn((column: unknown, values: unknown) => {
      filters.push([column, values]);
      return { column, values };
    }),
    eq: vi.fn((column: unknown, value: unknown) => {
      filters.push([column, value]);
      return { column, value };
    }),
  };
});

// Distinct sentinels per column so a wrong filter is visible in `__filters`.
vi.mock('@op/db/schema', () => ({
  profiles: {
    id: 'profiles.id',
    name: 'profiles.name',
    email: 'profiles.email',
  },
  users: {
    __table: 'users.table',
    authUserId: 'users.auth_user_id',
    profileId: 'users.profile_id',
    name: 'users.name',
  },
  decisionProcessResultSelections: {
    __table: 'selections.table',
    processResultId: 'selections.process_result_id',
    proposalId: 'selections.proposal_id',
    allocated: 'selections.allocated',
  },
  stateTransitionHistory: {
    __table: 'transitions.table',
    id: 'transitions.id',
    processInstanceId: 'transitions.process_instance_id',
    transitionData: 'transitions.transition_data',
    transitionedAt: 'transitions.transitioned_at',
  },
}));

vi.mock('../email/recipients', () => ({
  listMemberProfileRecipientsByProfile: vi.fn(),
}));

vi.mock('./getProposalsForPhase', () => ({
  getAttachedProposalIds: vi.fn(),
  getProposalIdsForPhase: vi.fn(),
}));

import { db } from '@op/db/client';

import {
  type EmailRecipient,
  listMemberProfileRecipientsByProfile,
} from '../email/recipients';
import {
  getAttachedProposalIds,
  getProposalIdsForPhase,
} from './getProposalsForPhase';
import { listResultNotificationRecipients } from './listResultNotificationRecipients';

const INSTANCE_ID = '11111111-1111-4111-8111-111111111111';
const RESULT_ID = '22222222-2222-4222-8222-222222222222';
const TRANSITION_ID = '33333333-3333-4333-8333-333333333333';
const PREVIOUS_PHASE_ID = 'review';

const MESSAGES = {
  selected: 'You were selected',
  notSelected: 'Not this round',
};

const state = () =>
  db as unknown as {
    __selections: { rows: Array<unknown> };
    __transitions: { rows: Array<unknown> };
    __names: { rows: Array<unknown> };
    __filters: Array<[unknown, unknown]>;
  };

const findResult = vi.mocked(db.query.decisionProcessResults.findFirst);
const findInstance = vi.mocked(db.query.processInstances.findFirst);
const findProposals = vi.mocked(db.query.proposals.findMany);
const mockPhaseIds = vi.mocked(getProposalIdsForPhase);
const mockAttachedIds = vi.mocked(getAttachedProposalIds);
const mockAudiences = vi.mocked(listMemberProfileRecipientsByProfile);

const ADA: EmailRecipient = {
  authUserId: 'auth-ada',
  email: 'ada@example.com',
};
const BO: EmailRecipient = { authUserId: 'auth-bo', email: 'bo@example.com' };

const proposal = ({
  id,
  title,
  profileId,
  budget = { amount: 12000, currency: 'USD' },
  deletedAt = null as string | null,
  moderationDetachedAt = null as string | null,
}: {
  id: string;
  title: string;
  profileId: string;
  budget?: unknown;
  deletedAt?: string | null;
  moderationDetachedAt?: string | null;
}) => ({
  id,
  profileId,
  deletedAt,
  moderationDetachedAt,
  proposalData: { budget },
  profile: { name: title },
});

const audienceByProfile = (map: Record<string, Array<EmailRecipient>>) =>
  mockAudiences.mockImplementation(async (profileIds) => {
    const entries = profileIds.flatMap((id) =>
      map[id]
        ? ([[id, map[id]]] as Array<[string, Array<EmailRecipient>]>)
        : [],
    );
    return new Map(entries);
  });

const run = () =>
  listResultNotificationRecipients({
    processInstanceId: INSTANCE_ID,
    processResultId: RESULT_ID,
    transitionHistoryId: TRANSITION_ID,
    previousPhaseId: PREVIOUS_PHASE_ID,
  });

describe('listResultNotificationRecipients', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state().__filters.length = 0;
    state().__names.rows = [
      { authUserId: 'auth-ada', profileName: 'Ada' },
      { authUserId: 'auth-bo', profileName: 'Bo' },
    ];
    state().__selections.rows = [
      { proposalId: 'selected-1', allocated: '8000' },
    ];
    state().__transitions.rows = [
      {
        toStateId: 'voting',
        transitionData: { manualSelection: { resultNotifications: MESSAGES } },
      },
    ];
    findResult.mockResolvedValue({ id: RESULT_ID, success: true } as never);
    findInstance.mockResolvedValue({
      id: INSTANCE_ID,
      name: 'Participatory Budgeting 2026',
      instanceData: { phases: [{ phaseId: 'voting', name: 'Voting' }] },
      currentStateId: 'voting',
      profile: { slug: 'pb-2026' },
    } as never);
    mockPhaseIds.mockResolvedValue(['selected-1', 'not-selected-1']);
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
      }),
      proposal({
        id: 'not-selected-1',
        title: 'Bike Lane Study',
        profileId: 'profile-b-not-selected',
        budget: { amount: 3000, currency: 'USD' },
      }),
    ] as never);
    audienceByProfile({
      'profile-a-selected': [ADA],
      'profile-b-not-selected': [BO],
    });
  });

  // Guards the regression to "the latest row", which no fixture can catch.
  it('addresses the result row and the transition row by id', async () => {
    await run();

    expect(state().__filters).toContainEqual(['transitions.id', TRANSITION_ID]);
    expect(state().__filters).not.toContainEqual([
      'transitions.process_instance_id',
      INSTANCE_ID,
    ]);
    expect(state().__filters).toContainEqual([
      'selections.process_result_id',
      RESULT_ID,
    ]);
    expect(findResult).toHaveBeenCalledWith({
      where: { id: RESULT_ID, processInstanceId: INSTANCE_ID },
    });
  });

  it('asks the shared resolver once for every proposal profile', async () => {
    await run();

    expect(mockAudiences).toHaveBeenCalledTimes(1);
    expect(mockAudiences).toHaveBeenCalledWith([
      'profile-a-selected',
      'profile-b-not-selected',
    ]);
  });

  // Structural, because fixtures alone can't prove a column goes unread.
  it('never reads an address of its own', async () => {
    await run();

    const nameSelect = vi
      .mocked(db.select)
      .mock.calls.map(([columns]) => Object.values(columns ?? {}))
      .find((columns) => columns.includes('profiles.name'));

    expect(nameSelect).toEqual([
      'users.auth_user_id',
      'profiles.name',
      'users.name',
    ]);
    expect(nameSelect).not.toContain('profiles.email');
  });

  // An award to a proposal that asked for nothing was entered in the
  // process's currency, so that is the currency its author is told.
  it('prices an award to a budgetless proposal in the process currency', async () => {
    findInstance.mockResolvedValue({
      id: INSTANCE_ID,
      name: 'Participatory Budgeting 2026',
      instanceData: {
        phases: [{ phaseId: 'voting', name: 'Voting' }],
        proposalTemplate: {
          properties: {
            budget: {
              type: 'object',
              properties: { currency: { type: 'string', const: 'EUR' } },
            },
          },
        },
      },
      currentStateId: 'voting',
      profile: { slug: 'pb-2026' },
    } as never);
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
        budget: null,
      }),
    ] as never);

    const result = await run();

    expect(result).toMatchObject({
      ok: true,
      notification: {
        recipients: [
          expect.objectContaining({
            values: expect.objectContaining({ amount: '€8,000' }),
          }),
        ],
      },
    });
  });

  it('splits the phase pool by the named result row', async () => {
    const result = await run();

    expect(result).toEqual({
      ok: true,
      notification: {
        processTitle: 'Participatory Budgeting 2026',
        processProfileSlug: 'pb-2026',
        publishesResults: true,
        messages: MESSAGES,
        recipients: [
          {
            email: 'ada@example.com',
            proposalProfileId: 'profile-a-selected',
            outcome: 'selected',
            values: {
              name: 'Ada',
              proposal: 'Community Garden Revamp',
              amount: '$8,000',
              phase: 'Voting',
            },
          },
          {
            email: 'bo@example.com',
            proposalProfileId: 'profile-b-not-selected',
            outcome: 'notSelected',
            values: {
              name: 'Bo',
              proposal: 'Bike Lane Study',
              amount: '',
              phase: 'Voting',
            },
          },
        ],
      },
    });
  });

  // The final phase's own window can produce a proposal the previous phase
  // never held, so the result row has to be what decides.
  it('funds a selected proposal that was never in the candidate pool', async () => {
    state().__selections.rows = [
      { proposalId: 'selected-1', allocated: null },
      { proposalId: 'late-1', allocated: null },
    ];
    mockPhaseIds.mockResolvedValue(['selected-1']);
    state().__names.rows = [
      ...state().__names.rows,
      { authUserId: 'auth-cy', profileName: 'Cy' },
    ];
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
      }),
      proposal({
        id: 'late-1',
        title: 'Late Entry',
        profileId: 'profile-late',
        budget: { amount: 500, currency: 'USD' },
      }),
    ] as never);
    audienceByProfile({
      'profile-a-selected': [ADA],
      'profile-late': [{ authUserId: 'auth-cy', email: 'cy@example.com' }],
    });

    const result = await run();

    expect(result).toMatchObject({
      ok: true,
      notification: {
        recipients: [
          expect.objectContaining({ outcome: 'selected' }),
          expect.objectContaining({
            outcome: 'selected',
            values: expect.objectContaining({ amount: '' }),
          }),
        ],
      },
    });
  });

  it('mails every collaborator once, per proposal', async () => {
    mockPhaseIds.mockResolvedValue(['selected-1']);
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
      }),
    ] as never);
    // Two accounts in one inbox in different case, plus an anonymous account.
    audienceByProfile({
      'profile-a-selected': [
        ADA,
        { authUserId: 'auth-ada-dup', email: 'ADA@example.com' },
        BO,
        { authUserId: 'auth-anon', email: null },
      ],
    });
    state().__names.rows = [
      ...state().__names.rows,
      { authUserId: 'auth-ada-dup', profileName: 'Ada' },
      { authUserId: 'auth-anon', profileName: 'Anon' },
    ];

    const result = await run();

    expect(result.ok && result.notification.recipients).toEqual([
      expect.objectContaining({ email: 'ada@example.com' }),
      expect.objectContaining({ email: 'bo@example.com' }),
    ]);
  });

  it('still mails an author with no profile to take a name from', async () => {
    state().__names.rows = [{ authUserId: 'auth-ada', profileName: 'Ada' }];

    const result = await run();

    expect(result.ok && result.notification.recipients).toEqual([
      expect.objectContaining({
        email: 'ada@example.com',
        values: expect.objectContaining({ name: 'Ada' }),
      }),
      expect.objectContaining({
        email: 'bo@example.com',
        values: expect.objectContaining({ name: 'there' }),
      }),
    ]);
  });

  it('falls back to the account name when the profile has none', async () => {
    state().__names.rows = [
      { authUserId: 'auth-ada', profileName: null, userName: 'Ada A.' },
      { authUserId: 'auth-bo', profileName: 'Bo', userName: 'ignored' },
    ];

    const result = await run();

    expect(result.ok && result.notification.recipients).toEqual([
      expect.objectContaining({
        values: expect.objectContaining({ name: 'Ada A.' }),
      }),
      expect.objectContaining({
        values: expect.objectContaining({ name: 'Bo' }),
      }),
    ]);
  });

  it('skips a proposal that is no longer reachable', async () => {
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
        moderationDetachedAt: '2026-01-01T00:00:00Z',
      }),
      proposal({
        id: 'not-selected-1',
        title: 'Bike Lane Study',
        profileId: 'profile-b-not-selected',
        deletedAt: '2026-01-01T00:00:00Z',
      }),
    ] as never);

    await expect(run()).resolves.toEqual({ ok: false, reason: 'noRecipients' });
    expect(mockAudiences).toHaveBeenCalledWith([]);
  });

  // Re-resolving "the latest successful result" would find none here and mail
  // the whole pool.
  it('sends nothing once the result it announces has been retired', async () => {
    findResult.mockResolvedValue({ id: RESULT_ID, success: false } as never);

    await expect(run()).resolves.toEqual({
      ok: false,
      reason: 'resultRetired',
    });
  });

  it('sends nothing once the published transition has been reverted', async () => {
    state().__transitions.rows = [];

    await expect(run()).resolves.toEqual({
      ok: false,
      reason: 'transitionReverted',
    });
  });

  it('splits the phase pool by the proposals a mid-process transition advanced', async () => {
    mockAttachedIds.mockResolvedValue(['selected-1']);

    const result = await listResultNotificationRecipients({
      processInstanceId: INSTANCE_ID,
      transitionHistoryId: TRANSITION_ID,
      previousPhaseId: PREVIOUS_PHASE_ID,
    });

    expect(findResult).not.toHaveBeenCalled();
    expect(mockAttachedIds).toHaveBeenCalledWith({
      transitionHistoryId: TRANSITION_ID,
    });
    expect(result).toMatchObject({
      ok: true,
      notification: {
        publishesResults: false,
        recipients: [
          {
            email: 'ada@example.com',
            outcome: 'selected',
            values: { proposal: 'Community Garden Revamp', amount: '' },
          },
          {
            email: 'bo@example.com',
            outcome: 'notSelected',
            values: { proposal: 'Bike Lane Study', amount: '' },
          },
        ],
      },
    });
  });

  it.each([
    ['no admin composed them', { manualSelection: {} }],
    [
      'only one side was stamped',
      { manualSelection: { resultNotifications: { selected: 'Selected' } } },
    ],
    [
      'a side is blank',
      {
        manualSelection: {
          resultNotifications: { selected: 'Selected', notSelected: '   ' },
        },
      },
    ],
  ])('throws when %s', async (_label, transitionData) => {
    state().__transitions.rows = [{ transitionData }];

    await expect(run()).rejects.toThrow(/no author notifications/);
  });

  it('sends nothing when no author has a usable address', async () => {
    mockPhaseIds.mockResolvedValue(['selected-1']);
    findProposals.mockResolvedValue([
      proposal({
        id: 'selected-1',
        title: 'Community Garden Revamp',
        profileId: 'profile-a-selected',
      }),
    ] as never);
    audienceByProfile({
      'profile-a-selected': [{ authUserId: 'auth-anon', email: null }],
    });

    await expect(run()).resolves.toEqual({ ok: false, reason: 'noRecipients' });
  });
});
