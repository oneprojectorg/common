import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { getPresetRules } from '../getPresetRules';
import { decisionPermission } from '../permissions';
import {
  type PhaseInviteBackfillMember,
  type PhaseInviteBackfillPhase,
  getPhaseInviteBackfill,
  getResultsPhase,
} from './phaseInviteBackfill';

const { READ, ADMIN } = permission;
const { SUBMIT_PROPOSALS, REVIEW, VOTE, DEVELOP_PROPOSALS, INVITE_MEMBERS } =
  decisionPermission;

const submissions = {
  profileId: 'submissions',
  sortOrder: 0,
  rules: getPresetRules('submissions'),
};
const review = {
  profileId: 'review',
  sortOrder: 1,
  rules: getPresetRules('review'),
};
const voting = {
  profileId: 'voting',
  sortOrder: 2,
  rules: getPresetRules('voting'),
};
const results = {
  profileId: 'results',
  sortOrder: 3,
  rules: getPresetRules('results'),
};
const phases = [submissions, review, voting, results];

const member = (
  decisions: number,
  rest: Partial<PhaseInviteBackfillMember> = {},
): PhaseInviteBackfillMember => ({
  authUserId: 'member',
  access: { profile: READ, decisions },
  phaseProfileIds: new Set(),
  ...rest,
});

describe('getPhaseInviteBackfill', () => {
  it('invites a member to each phase whose actions they hold, with read and only those actions', () => {
    const backfill = getPhaseInviteBackfill({
      members: [member(READ | permission.UPDATE | SUBMIT_PROPOSALS | VOTE)],
      phases,
    });

    expect(backfill.invites).toEqual([
      {
        authUserId: 'member',
        phaseProfileId: 'submissions',
        decisions: READ | SUBMIT_PROPOSALS,
      },
      {
        authUserId: 'member',
        phaseProfileId: 'voting',
        decisions: READ | VOTE,
      },
    ]);
    expect(backfill.viewOnlyInvites).toEqual([]);
    expect(backfill.members).toBe(1);
  });

  it('gives a phase with several actions only the ones the member holds', () => {
    const submitAndDevelop = {
      profileId: 'develop',
      sortOrder: 0,
      rules: getPresetRules('develop'),
    };
    submitAndDevelop.rules.proposals = { submit: true, develop: true };

    const backfill = getPhaseInviteBackfill({
      members: [member(READ | DEVELOP_PROPOSALS | REVIEW)],
      phases: [submitAndDevelop, results],
    });

    expect(backfill.invites).toEqual([
      {
        authUserId: 'member',
        phaseProfileId: 'develop',
        decisions: READ | DEVELOP_PROPOSALS,
      },
    ]);
  });

  it('gives a member who holds no action of any phase a view-only invite to the results phase', () => {
    const backfill = getPhaseInviteBackfill({
      members: [member(READ | INVITE_MEMBERS)],
      phases,
    });

    expect(backfill.invites).toEqual([]);
    expect(backfill.viewOnlyInvites).toEqual([
      { authUserId: 'member', phaseProfileId: 'results', decisions: READ },
    ]);
  });

  it('gives no view-only invite to a member who could not read the decision', () => {
    const backfill = getPhaseInviteBackfill({
      members: [member(0, { access: {} })],
      phases,
    });

    expect(backfill.invites).toEqual([]);
    expect(backfill.viewOnlyInvites).toEqual([]);
    expect(backfill.skipped).toBe(1);
  });

  it('skips admins through the profile or the decisions zone', () => {
    const backfill = getPhaseInviteBackfill({
      members: [
        member(READ | VOTE, {
          authUserId: 'profile-admin',
          access: { profile: ADMIN, decisions: READ | VOTE },
        }),
        member(ADMIN | VOTE, { authUserId: 'decisions-admin' }),
      ],
      phases,
    });

    expect(backfill).toEqual({
      members: 0,
      admins: 2,
      invites: [],
      viewOnlyInvites: [],
      skipped: 0,
    });
  });

  it('leaves the phases a member is already on, and gives no view-only invite to a member on any phase', () => {
    const backfill = getPhaseInviteBackfill({
      members: [
        member(SUBMIT_PROPOSALS | VOTE, {
          authUserId: 'on-voting',
          phaseProfileIds: new Set(['voting']),
        }),
        member(READ, {
          authUserId: 'on-review',
          phaseProfileIds: new Set(['review']),
        }),
      ],
      phases,
    });

    expect(backfill.invites).toEqual([
      {
        authUserId: 'on-voting',
        phaseProfileId: 'submissions',
        decisions: READ | SUBMIT_PROPOSALS,
      },
    ]);
    expect(backfill.viewOnlyInvites).toEqual([]);
    expect(backfill.skipped).toBe(2);
  });

  it('invites nobody to a decision with no phases', () => {
    const backfill = getPhaseInviteBackfill({
      members: [member(VOTE)],
      phases: [],
    });

    expect(backfill.invites).toEqual([]);
    expect(backfill.viewOnlyInvites).toEqual([]);
  });
});

describe('getResultsPhase', () => {
  it('picks the last phase with results rules', () => {
    const withResults: PhaseInviteBackfillPhase = {
      ...review,
      rules: { ...review.rules, results: { display: 'full' } },
    };

    expect(getResultsPhase([submissions, withResults, voting])).toBe(
      withResults,
    );
  });

  it('falls back to the last phase by order when no phase has results rules', () => {
    expect(getResultsPhase([voting, results, submissions])).toBe(results);
  });
});
