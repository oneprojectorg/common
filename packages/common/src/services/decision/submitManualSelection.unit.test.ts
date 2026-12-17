import { db } from '@op/db/client';
import { event } from '@op/events';
import type { User } from '@op/supabase/lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assertProfileAccess, assertUserByAuthId } from '../assert';
import { getProposalIdsForPhase } from './getProposalsForPhase';
import { processResults } from './processResults';
import { runGenerateReviewAssignments } from './runGenerateReviewAssignments';
import { scheduleResultsPublished } from './scheduleResultsPublished';
import { submitManualSelection } from './submitManualSelection';

// Unit test: drives submitManualSelection through a review-enabled phase and
// asserts review-assignment generation is invoked with the transition's data
// AFTER the transaction commits. The commit ordering is the regression guard —
// generateReviewAssignments reads the just-attached proposals on the pooled
// connection, so it must run after commit, not inside the transaction.

vi.mock('@op/db/client', () => ({
  db: {
    query: {
      processInstances: {
        findFirst: vi.fn(),
      },
    },
    transaction: vi.fn(),
  },
  and: vi.fn(),
  desc: vi.fn(),
  eq: vi.fn(),
  inArray: vi.fn(),
}));

vi.mock('@op/db/schema', () => ({
  ProcessStatus: { PUBLISHED: 'published' },
  decisionTransitionProposals: {},
  processInstances: {},
  proposalHistory: {},
  stateTransitionHistory: {},
}));

vi.mock('@op/events', () => ({
  Events: {
    manualSelectionsConfirmed: { name: 'manualSelectionsConfirmed' },
    decisionResultsNotified: { name: 'decisionResultsNotified' },
  },
  event: { send: vi.fn(() => Promise.resolve()) },
}));

vi.mock('access-zones', () => ({
  permission: { ADMIN: 4 },
}));

vi.mock('../assert', () => ({
  assertUserByAuthId: vi.fn(),
  assertProfileAccess: vi.fn(),
}));

vi.mock('./getProposalsForPhase', () => ({
  getProposalIdsForPhase: vi.fn(),
}));

vi.mock('./processResults', () => ({
  processResults: vi.fn(),
}));

vi.mock('./runGenerateReviewAssignments', () => ({
  runGenerateReviewAssignments: vi.fn(() => Promise.resolve()),
}));

vi.mock('./scheduleResultsPublished', () => ({
  scheduleResultsPublished: vi.fn(),
}));

const mockFindFirst = vi.mocked(db.query.processInstances.findFirst);
const mockTransaction = vi.mocked(db.transaction);
const mockAssertUserByAuthId = vi.mocked(assertUserByAuthId);
const mockAssertProfileAccess = vi.mocked(assertProfileAccess);
const mockGetProposalIdsForPhase = vi.mocked(getProposalIdsForPhase);
const mockProcessResults = vi.mocked(processResults);
const mockRunGenerateReviewAssignments = vi.mocked(
  runGenerateReviewAssignments,
);

const AUTH_USER_ID = 'auth-1';
const USER_PROFILE_ID = 'user-profile-1';
const DECISION_PROFILE_ID = 'profile-1';
const INSTANCE_ID = 'instance-1';
const PREVIOUS_PHASE_ID = 'phase-1';
const CURRENT_PHASE_ID = 'phase-2';
const TRANSITION_HISTORY_ID = 'trans-1';

const user = { id: AUTH_USER_ID } as unknown as User;

/**
 * instanceData with three phases so the current phase (index 1) has a previous
 * phase (manual selection requires one) and is NOT the last phase (keeps
 * processResults out of the transaction). The current phase enables reviews.
 */
function instanceData(review: boolean) {
  return {
    phases: [
      { phaseId: PREVIOUS_PHASE_ID, name: 'Submission', rules: {} },
      {
        phaseId: CURRENT_PHASE_ID,
        name: 'Review',
        rules: { proposals: { review } },
      },
      { phaseId: 'phase-3', name: 'Voting', rules: {} },
    ],
    config: { reviewsPolicy: 'full_coverage' },
  };
}

/**
 * A chainable Drizzle-query-builder stand-in. Every builder method returns the
 * same object; awaiting the chain dequeues the next queued result in call
 * order. `tx` awaits happen sequentially in submitManualSelection, so a single
 * FIFO queue mirrors execution.
 *
 * Pass `recorded` to capture the payloads handed to `.set(...)`.
 */
function makeTx(results: unknown[], recorded?: { set: unknown[] }) {
  const builder: Record<string, unknown> = {};
  const chain = () => builder;
  for (const method of [
    'select',
    'selectDistinctOn',
    'from',
    'where',
    'orderBy',
    'limit',
    'for',
    'update',
    'insert',
    'values',
  ]) {
    builder[method] = vi.fn(chain);
  }
  builder.set = vi.fn((value: unknown) => {
    recorded?.set.push(value);
    return builder;
  });
  builder.then = (
    resolve: (v: unknown) => unknown,
    reject: (e: unknown) => unknown,
  ) => Promise.resolve(results.shift()).then(resolve, reject);
  return builder;
}

/** Queue of tx-chain results for the happy path, in execution order. */
function happyPathResults() {
  return [
    // lockedInstance (SELECT ... FOR UPDATE on processInstances)
    [
      {
        currentStateId: CURRENT_PHASE_ID,
        status: 'published',
        instanceData: instanceData(true),
      },
    ],
    // latestRow (SELECT ... FOR UPDATE on stateTransitionHistory)
    [
      {
        id: TRANSITION_HISTORY_ID,
        toStateId: CURRENT_PHASE_ID,
        transitionData: null,
        triggeredByProfileId: 'someone',
        selectionConfirmedAt: null,
      },
    ],
    // attachedRows (no proposals attached yet)
    [],
    // UPDATE stateTransitionHistory
    undefined,
    // latestHistoryRows (one per unique proposal)
    [
      { proposalId: 'prop-1', historyId: 'hist-1' },
      { proposalId: 'prop-2', historyId: 'hist-2' },
    ],
    // INSERT decisionTransitionProposals
    undefined,
  ];
}

describe('submitManualSelection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertUserByAuthId.mockResolvedValue({
      profileId: USER_PROFILE_ID,
    } as never);
    mockAssertProfileAccess.mockResolvedValue(undefined as never);
    mockGetProposalIdsForPhase.mockResolvedValue(['prop-1', 'prop-2']);
    mockFindFirst.mockResolvedValue({
      profileId: DECISION_PROFILE_ID,
      status: 'published',
      currentStateId: CURRENT_PHASE_ID,
      instanceData: instanceData(true),
    } as never);
  });

  it('generates review assignments after the transaction commits', async () => {
    const callOrder: string[] = [];
    mockTransaction.mockImplementation(async (cb) => {
      const result = await (cb as (tx: unknown) => Promise<unknown>)(
        makeTx(happyPathResults()),
      );
      callOrder.push('tx-commit');
      return result;
    });
    mockRunGenerateReviewAssignments.mockImplementation(async () => {
      callOrder.push('generate-review-assignments');
    });

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      user,
    });

    expect(mockRunGenerateReviewAssignments).toHaveBeenCalledTimes(1);
    expect(mockRunGenerateReviewAssignments).toHaveBeenCalledWith({
      instanceId: INSTANCE_ID,
      fromPhaseId: PREVIOUS_PHASE_ID,
      toPhaseId: CURRENT_PHASE_ID,
      phases: instanceData(true).phases,
      advanceResult: {
        conflict: false,
        transitionHistoryId: TRANSITION_HISTORY_ID,
        selectedProposalIds: ['prop-1', 'prop-2'],
        selectionAwaitingApproval: false,
      },
    });
    // The regression guard: generation runs strictly after the tx commits.
    expect(callOrder).toEqual(['tx-commit', 'generate-review-assignments']);
    expect(mockProcessResults).not.toHaveBeenCalled();
    expect(scheduleResultsPublished).not.toHaveBeenCalled();
  });

  it('does not generate review assignments when the phase has no review rule', async () => {
    mockFindFirst.mockResolvedValue({
      profileId: DECISION_PROFILE_ID,
      status: 'published',
      currentStateId: CURRENT_PHASE_ID,
      instanceData: instanceData(false),
    } as never);
    const results = happyPathResults();
    results[0] = [
      {
        currentStateId: CURRENT_PHASE_ID,
        status: 'published',
        instanceData: instanceData(false),
      },
    ];
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(makeTx(results)),
    );

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      user,
    });

    expect(mockRunGenerateReviewAssignments).not.toHaveBeenCalled();
  });

  it('does not generate review assignments when the transaction fails', async () => {
    // lockedInstance no longer published → ConflictError inside the tx.
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx([
            [
              {
                currentStateId: CURRENT_PHASE_ID,
                status: 'archived',
                instanceData: instanceData(true),
              },
            ],
          ]),
        ),
    );

    await expect(
      submitManualSelection({
        processInstanceId: INSTANCE_ID,
        proposalIds: ['prop-1', 'prop-2'],
        user,
      }),
    ).rejects.toThrow();

    expect(mockRunGenerateReviewAssignments).not.toHaveBeenCalled();
    expect(event.send).not.toHaveBeenCalled();
  });
});

/** Three phases with the CURRENT one last, so this call publishes results. */
const lastPhaseInstanceData = () => ({
  phases: [
    { phaseId: 'phase-0', name: 'Submission', rules: {} },
    { phaseId: PREVIOUS_PHASE_ID, name: 'Review', rules: {} },
    { phaseId: CURRENT_PHASE_ID, name: 'Voting', rules: {} },
  ],
  config: { reviewsPolicy: 'full_coverage' },
});

/** The happy-path tx results with the locked instance swapped for `data`. */
const resultsFor = (data: unknown) => {
  const results = happyPathResults();
  results[0] = [
    {
      currentStateId: CURRENT_PHASE_ID,
      status: 'published',
      instanceData: data,
    },
  ];
  return results;
};

const lastPhaseResults = () => resultsFor(lastPhaseInstanceData());

describe('submitManualSelection author notifications', () => {
  const PROCESS_RESULT_ID = 'result-1';
  const messages = {
    selected: 'You were selected',
    notSelected: 'Not this round',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertUserByAuthId.mockResolvedValue({
      profileId: USER_PROFILE_ID,
    } as never);
    mockAssertProfileAccess.mockResolvedValue(undefined as never);
    mockGetProposalIdsForPhase.mockResolvedValue(['prop-1', 'prop-2']);
    mockProcessResults.mockResolvedValue({
      resultId: PROCESS_RESULT_ID,
      selectedCount: 2,
      isRepublish: false,
    });
    mockFindFirst.mockResolvedValue({
      profileId: DECISION_PROFILE_ID,
      status: 'published',
      currentStateId: CURRENT_PHASE_ID,
      instanceData: lastPhaseInstanceData(),
    } as never);
  });

  it('stamps the messages on the transition row and announces the result row', async () => {
    const recorded = { set: [] as unknown[] };
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx(lastPhaseResults(), recorded),
        ),
    );

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      resultNotifications: messages,
      user,
    });

    expect(recorded.set[0]).toMatchObject({
      transitionData: {
        manualSelection: { resultNotifications: messages },
      },
    });
    expect(event.send).toHaveBeenCalledWith({
      name: 'decisionResultsNotified',
      data: {
        processInstanceId: INSTANCE_ID,
        processResultId: PROCESS_RESULT_ID,
        transitionHistoryId: TRANSITION_HISTORY_ID,
        previousPhaseId: PREVIOUS_PHASE_ID,
      },
    });
  });

  it('trims the stored copy so trailing whitespace is not emailed', async () => {
    const recorded = { set: [] as unknown[] };
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx(lastPhaseResults(), recorded),
        ),
    );

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      resultNotifications: {
        selected: '  You were selected\n',
        notSelected: '\tNot this round  ',
      },
      user,
    });

    expect(recorded.set[0]).toMatchObject({
      transitionData: {
        manualSelection: { resultNotifications: messages },
      },
    });
    expect(recorded.set).toHaveLength(1);
  });

  // The review-selection flow reaches this path composing nothing.
  it('publishes without announcing anything when no messages are supplied', async () => {
    const recorded = { set: [] as unknown[] };
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx(lastPhaseResults(), recorded),
        ),
    );

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      user,
    });

    expect(mockProcessResults).toHaveBeenCalledTimes(1);
    expect(scheduleResultsPublished).toHaveBeenCalledWith({
      processId: INSTANCE_ID,
      publishedByUserId: AUTH_USER_ID,
      path: 'selection_confirmed',
      winnerCount: 2,
      isRepublish: false,
    });
    expect(recorded.set[0]).not.toMatchObject({
      transitionData: { manualSelection: { resultNotifications: {} } },
    });
    expect(event.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'decisionResultsNotified' }),
    );
  });

  // The message has to name the offending side, or the admin is sent to the
  // wrong tab.
  it.each([
    [
      'the selected message is blank',
      { selected: '   ', notSelected: 'Not this round' },
      /selected message must be between/,
    ],
    [
      'the not-selected message is blank',
      { selected: 'You were selected', notSelected: '   ' },
      /notSelected message must be between/,
    ],
    [
      'a message is over the length cap',
      { selected: 'a'.repeat(4001), notSelected: 'Not this round' },
      /selected message must be between 1 and 4000/,
    ],
  ])(
    'refuses to publish results when %s',
    async (_label, notifications, message) => {
      await expect(
        submitManualSelection({
          processInstanceId: INSTANCE_ID,
          proposalIds: ['prop-1', 'prop-2'],
          resultNotifications: notifications,
          user,
        }),
      ).rejects.toThrow(message);

      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockProcessResults).not.toHaveBeenCalled();
    },
  );

  const mockMidProcessPhase = () => {
    mockFindFirst.mockResolvedValue({
      profileId: DECISION_PROFILE_ID,
      status: 'published',
      currentStateId: CURRENT_PHASE_ID,
      instanceData: instanceData(false),
    } as never);
    const results = happyPathResults();
    results[0] = [
      {
        currentStateId: CURRENT_PHASE_ID,
        status: 'published',
        instanceData: instanceData(false),
      },
    ];
    const recorded = { set: [] as unknown[] };
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx(results, recorded),
        ),
    );
    return recorded;
  };

  it('announces the transition without publishing results on a mid-process phase', async () => {
    const recorded = mockMidProcessPhase();

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      resultNotifications: messages,
      user,
    });

    expect(recorded.set[0]).toMatchObject({
      transitionData: {
        manualSelection: { resultNotifications: messages },
      },
    });
    expect(mockProcessResults).not.toHaveBeenCalled();
    expect(event.send).toHaveBeenCalledWith({
      name: 'decisionResultsNotified',
      data: {
        processInstanceId: INSTANCE_ID,
        transitionHistoryId: TRANSITION_HISTORY_ID,
        previousPhaseId: PREVIOUS_PHASE_ID,
      },
    });
  });
  it('advances without announcing anything when a mid-process phase gets no messages', async () => {
    const recorded = mockMidProcessPhase();

    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: ['prop-1', 'prop-2'],
      user,
    });

    expect(recorded.set[0]).toMatchObject({
      transitionData: { manualSelection: { byProfileId: USER_PROFILE_ID } },
    });
    expect(recorded.set[0]).not.toMatchObject({
      transitionData: { manualSelection: { resultNotifications: {} } },
    });
    expect(event.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ name: 'decisionResultsNotified' }),
    );
  });
});

describe('submitManualSelection allocations', () => {
  const PROPOSAL_A = '00000000-0000-4000-8000-00000000000a';
  const PROPOSAL_B = '00000000-0000-4000-8000-00000000000b';
  const PROPOSAL_C = '00000000-0000-4000-8000-00000000000c';

  /** Points both the pre-check read and the locked read at `data`. */
  const mockInstance = (data: unknown) => {
    mockFindFirst.mockResolvedValue({
      profileId: DECISION_PROFILE_ID,
      status: 'published',
      currentStateId: CURRENT_PHASE_ID,
      instanceData: data,
    } as never);
    mockTransaction.mockImplementation(
      async (cb) =>
        await (cb as (tx: unknown) => Promise<unknown>)(
          makeTx(resultsFor(data)),
        ),
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertUserByAuthId.mockResolvedValue({
      profileId: USER_PROFILE_ID,
    } as never);
    mockAssertProfileAccess.mockResolvedValue(undefined as never);
    mockGetProposalIdsForPhase.mockResolvedValue([PROPOSAL_A, PROPOSAL_B]);
    mockProcessResults.mockResolvedValue({
      resultId: 'result-1',
      selectedCount: 2,
      isRepublish: false,
    });
    mockInstance(lastPhaseInstanceData());
  });

  it('hands each awarded amount to the result write', async () => {
    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: [PROPOSAL_A, PROPOSAL_B],
      allocations: [
        { proposalId: PROPOSAL_A, amount: 500 },
        { proposalId: PROPOSAL_B, amount: 1200.5 },
      ],
      user,
    });

    expect(mockProcessResults).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: new Map([
          [PROPOSAL_A, 500],
          [PROPOSAL_B, 1200.5],
        ]),
      }),
    );
  });

  it('writes no amounts when none are supplied', async () => {
    await submitManualSelection({
      processInstanceId: INSTANCE_ID,
      proposalIds: [PROPOSAL_A, PROPOSAL_B],
      user,
    });

    expect(mockProcessResults).toHaveBeenCalledWith(
      expect.objectContaining({ allocations: undefined }),
    );
  });

  it.each([
    [
      'an amount is missing for a selected proposal',
      [{ proposalId: PROPOSAL_A, amount: 500 }],
      new RegExp(`Missing an awarded amount for proposal ${PROPOSAL_B}`),
    ],
    [
      'an amount names a proposal that is not selected',
      [
        { proposalId: PROPOSAL_A, amount: 500 },
        { proposalId: PROPOSAL_B, amount: 500 },
        { proposalId: PROPOSAL_C, amount: 500 },
      ],
      new RegExp(
        `Proposal ${PROPOSAL_C} has an awarded amount but is not selected`,
      ),
    ],
    [
      'a proposal has two amounts',
      [
        { proposalId: PROPOSAL_A, amount: 500 },
        { proposalId: PROPOSAL_A, amount: 600 },
        { proposalId: PROPOSAL_B, amount: 500 },
      ],
      new RegExp(`Proposal ${PROPOSAL_A} has more than one awarded amount`),
    ],
    [
      'an amount is negative',
      [
        { proposalId: PROPOSAL_A, amount: -1 },
        { proposalId: PROPOSAL_B, amount: 500 },
      ],
      new RegExp(
        `Awarded amount for proposal ${PROPOSAL_A} must be a number of 0 or more`,
      ),
    ],
    [
      'an amount names a malformed proposal id',
      [
        { proposalId: 'not-a-uuid', amount: 500 },
        { proposalId: PROPOSAL_B, amount: 500 },
      ],
      /Awarded amount names an invalid proposal id: not-a-uuid/,
    ],
    [
      'an amount is not a number',
      [
        { proposalId: PROPOSAL_A, amount: Number.NaN },
        { proposalId: PROPOSAL_B, amount: 500 },
      ],
      new RegExp(
        `Awarded amount for proposal ${PROPOSAL_A} must be a number of 0 or more`,
      ),
    ],
  ])('refuses to publish when %s', async (_label, allocations, message) => {
    await expect(
      submitManualSelection({
        processInstanceId: INSTANCE_ID,
        proposalIds: [PROPOSAL_A, PROPOSAL_B],
        allocations,
        user,
      }),
    ).rejects.toThrow(message);

    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockProcessResults).not.toHaveBeenCalled();
  });

  it('rejects amounts on a phase that publishes nothing', async () => {
    mockInstance(instanceData(false));

    await expect(
      submitManualSelection({
        processInstanceId: INSTANCE_ID,
        proposalIds: [PROPOSAL_A, PROPOSAL_B],
        allocations: [
          { proposalId: PROPOSAL_A, amount: 500 },
          { proposalId: PROPOSAL_B, amount: 500 },
        ],
        user,
      }),
    ).rejects.toThrow(/only awarded when confirming the final phase/);

    expect(mockProcessResults).not.toHaveBeenCalled();
  });
});
