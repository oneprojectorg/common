import {
  trackPhaseTransitionConfirmed,
  trackResultsPhaseReached,
} from '@op/analytics';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type OnPhaseAdvancedInput, onPhaseAdvanced } from './onPhaseAdvanced';
import { processResults } from './processResults';
import { scheduleResultsPublished } from './scheduleResultsPublished';

vi.mock('@op/analytics', () => ({
  trackPhaseTransitionConfirmed: vi.fn().mockResolvedValue(undefined),
  trackResultsPhaseReached: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@op/events', () => ({
  Events: { phaseTransitioned: { name: 'decision/phase.transitioned' } },
  event: { send: vi.fn().mockResolvedValue(undefined) },
}));

vi.mock('./processResults', () => ({
  processResults: vi.fn(),
}));

vi.mock('./scheduleResultsPublished', () => ({
  scheduleResultsPublished: vi.fn(),
}));

vi.mock('./runGenerateReviewAssignments', () => ({
  runGenerateReviewAssignments: vi.fn().mockResolvedValue(undefined),
}));

const instanceId = 'instance-1';
const userId = 'auth-user-1';

function buildInput(
  overrides: Partial<OnPhaseAdvancedInput> = {},
): OnPhaseAdvancedInput {
  return {
    instanceId,
    fromPhaseId: 'submission',
    toPhaseId: 'voting',
    phases: [
      { phaseId: 'submission' },
      { phaseId: 'voting', rules: { voting: { submit: true } } },
      { phaseId: 'results' },
    ],
    advanceResult: {
      conflict: false,
      transitionHistoryId: 'transition-1',
      selectedProposalIds: [],
      selectionAwaitingApproval: false,
    },
    ...overrides,
  };
}

const toResults = {
  fromPhaseId: 'voting',
  toPhaseId: 'results',
} satisfies Partial<OnPhaseAdvancedInput>;

describe('onPhaseAdvanced analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(processResults).mockResolvedValue({
      resultId: 'result-1',
      selectedCount: 3,
      isRepublish: false,
    });
  });

  it('attributes a manual advance to the admin who triggered it', async () => {
    await onPhaseAdvanced(buildInput({ triggeredByUserId: userId }));

    expect(trackPhaseTransitionConfirmed).toHaveBeenCalledWith(
      userId,
      instanceId,
      {
        from_phase_id: 'submission',
        to_phase_id: 'voting',
        to_phase_kind: 'voting',
        trigger: 'manual',
      },
    );
    expect(trackResultsPhaseReached).not.toHaveBeenCalled();
  });

  it('attributes a scheduled advance to the instance without a person profile', async () => {
    await onPhaseAdvanced(buildInput());

    expect(trackPhaseTransitionConfirmed).toHaveBeenCalledWith(
      instanceId,
      instanceId,
      {
        from_phase_id: 'submission',
        to_phase_id: 'voting',
        to_phase_kind: 'voting',
        trigger: 'automatic',
        $process_person_profile: false,
      },
    );
  });

  it('reports the results phase when the advance reaches the last phase', async () => {
    await onPhaseAdvanced(
      buildInput({
        fromPhaseId: 'voting',
        toPhaseId: 'results',
        triggeredByUserId: userId,
      }),
    );

    const expectedProperties = {
      from_phase_id: 'voting',
      to_phase_id: 'results',
      to_phase_kind: 'results',
      trigger: 'manual',
    };
    expect(trackPhaseTransitionConfirmed).toHaveBeenCalledWith(
      userId,
      instanceId,
      expectedProperties,
    );
    expect(trackResultsPhaseReached).toHaveBeenCalledWith(
      userId,
      instanceId,
      expectedProperties,
    );
  });

  it('reports the advance when the selection waits for admin approval', async () => {
    await onPhaseAdvanced(
      buildInput({
        triggeredByUserId: userId,
        advanceResult: {
          conflict: false,
          transitionHistoryId: 'transition-1',
          selectedProposalIds: [],
          selectionAwaitingApproval: true,
        },
      }),
    );

    expect(trackPhaseTransitionConfirmed).toHaveBeenCalledOnce();
  });

  it('reports results published by the admin who advanced into the last phase', async () => {
    await onPhaseAdvanced(
      buildInput({ ...toResults, triggeredByUserId: userId }),
    );

    expect(scheduleResultsPublished).toHaveBeenCalledWith({
      processId: instanceId,
      publishedByUserId: userId,
      path: 'phase_advance',
      winnerCount: 3,
      isRepublish: false,
    });
  });

  it('reports results published by a scheduled advance with no admin', async () => {
    await onPhaseAdvanced(buildInput(toResults));

    expect(scheduleResultsPublished).toHaveBeenCalledWith(
      expect.objectContaining({
        processId: instanceId,
        publishedByUserId: undefined,
        path: 'phase_advance',
      }),
    );
  });

  it('does not report results while the selection waits for approval', async () => {
    await onPhaseAdvanced(
      buildInput({
        ...toResults,
        triggeredByUserId: userId,
        advanceResult: {
          conflict: false,
          transitionHistoryId: 'transition-1',
          selectedProposalIds: ['proposal-1'],
          selectionAwaitingApproval: true,
        },
      }),
    );

    expect(processResults).not.toHaveBeenCalled();
    expect(scheduleResultsPublished).not.toHaveBeenCalled();
  });

  it('does not report results when writing them fails', async () => {
    vi.mocked(processResults).mockRejectedValue(new Error('boom'));

    await onPhaseAdvanced(
      buildInput({ ...toResults, triggeredByUserId: userId }),
    );

    expect(scheduleResultsPublished).not.toHaveBeenCalled();
  });
});
