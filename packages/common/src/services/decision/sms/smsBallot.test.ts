import {
  createDecisionInstance,
  createDecisionProcess,
  createProposal,
  grantDecisionProfileAccess,
  readProfileIdForAuthUser,
} from '@op/common/testing/data';
import {
  TestPhoneAuthDataManager,
  advanceInstancePhase,
} from '@op/common/testing/helpers';
import { mockCollab } from '@op/common/testing/mocks/collab';
import { db, inArray, or, eq } from '@op/db/client';
import {
  ProposalStatus,
  processInstances,
  processPhases,
  profiles,
} from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { type PhoneNumber, parsePhoneNumber } from '../../notification/schemas';
import type { DecisionSchemaDefinition } from '../schemas/types';
import {
  addSmsBallotPicks,
  moveSmsBallotPick,
  removeSmsBallotPick,
  summarizeSmsBallot,
} from './smsBallot';

type RegisterCleanup = (fn: () => void | Promise<void>) => void;

const votingSchema = (votingRules: {
  voterBudget?: number;
  maxVotesPerMember?: number;
  ranked?: boolean;
}): DecisionSchemaDefinition => ({
  id: 'sms-ballot-test',
  version: '1.0.0',
  name: 'SMS Ballot Test',
  description: 'A voting-phase decision for ballot service tests',
  phases: [
    {
      id: 'submission',
      name: 'Submission',
      rules: {
        proposals: { submit: true },
        voting: { submit: false },
        advancement: { method: 'manual' as const, needsApproval: false },
      },
      selectionPipeline: { version: '1.0.0', blocks: [] },
    },
    {
      id: 'voting',
      name: 'Voting',
      rules: {
        proposals: { submit: false },
        voting: { submit: true, voterCostField: 'budget', ...votingRules },
        advancement: { method: 'manual' as const },
      },
    },
  ],
});

class SmsBallotFixture {
  private readonly phoneAuth: TestPhoneAuthDataManager;
  private readonly profileIds: string[] = [];
  private counter = 0;

  constructor(
    private readonly testId: string,
    onTestFinished: RegisterCleanup,
  ) {
    this.phoneAuth = new TestPhoneAuthDataManager(testId, onTestFinished);
    onTestFinished(() => this.cleanup());
  }

  private nextPhone(): PhoneNumber {
    const suffix = `${Math.abs(this.hash())}${this.counter++}`.slice(0, 7);
    return parsePhoneNumber(`+1500555${suffix.padStart(4, '0')}`);
  }

  private hash(): number {
    let value = 0;
    for (const char of this.testId) {
      value = (value * 31 + char.charCodeAt(0)) | 0;
    }
    return value % 10_000;
  }

  async createVoter() {
    const authUserId = await this.phoneAuth.createUser({
      phone: this.nextPhone(),
      confirmed: true,
    });
    return {
      authUserId,
      profileId: await readProfileIdForAuthUser(authUserId),
      email: null,
    };
  }

  async createVotingInstance({
    proposals: proposalBudgets,
    votingRules = {},
  }: {
    proposals: number[];
    votingRules?: {
      voterBudget?: number;
      maxVotesPerMember?: number;
      ranked?: boolean;
    };
  }) {
    const owner = await this.createVoter();
    const schema = votingSchema(votingRules);
    const process = await createDecisionProcess({
      createdByProfileId: owner.profileId,
      schema,
    });
    const { instance, profileId } = await createDecisionInstance({
      processId: process.id,
      ownerProfileId: owner.profileId,
      authUserId: owner.authUserId,
      email: owner.email,
      schema,
    });
    this.profileIds.push(profileId);

    const codes: number[] = [];
    for (const [index, budget] of proposalBudgets.entries()) {
      const title = `Proposal ${index + 1}`;
      const proposal = await createProposal({
        processInstanceId: instance.id,
        submittedByProfileId: owner.profileId,
        status: ProposalStatus.SUBMITTED,
        proposalData: {
          title,
          budget: { amount: budget, currency: 'USD' },
        },
      });
      this.profileIds.push(proposal.profileId);
      const { collaborationDocId } = proposal.proposalData as {
        collaborationDocId?: string;
      };
      if (collaborationDocId) {
        mockCollab.setDocFragments(collaborationDocId, {
          title,
          budget: JSON.stringify({ amount: budget, currency: 'USD' }),
        });
      }
      const row = await db.query.proposals.findFirst({
        where: { id: proposal.id },
        columns: { shortCode: true },
      });
      if (row?.shortCode == null) {
        throw new Error(`Proposal ${proposal.id} has no short code`);
      }
      codes.push(row.shortCode);
    }

    const advanced = await advanceInstancePhase({
      instanceId: instance.id,
      fromPhaseId: 'submission',
      toPhaseId: 'voting',
    });
    if (advanced.conflict) {
      throw new Error(`Could not open voting on ${instance.id}`);
    }

    return { instanceId: instance.id, instanceProfileId: profileId, codes };
  }

  async addVoter(instanceProfileId: string) {
    const voter = await this.createVoter();
    await grantDecisionProfileAccess({
      profileId: instanceProfileId,
      authUserId: voter.authUserId,
      email: voter.email,
      isAdmin: false,
    });
    return voter;
  }

  private async cleanup() {
    if (this.profileIds.length > 0) {
      // An instance's phase profiles outlive it unless deleted with it.
      await db
        .delete(profiles)
        .where(
          or(
            inArray(profiles.id, this.profileIds),
            inArray(
              profiles.id,
              db
                .select({ id: processPhases.profileId })
                .from(processPhases)
                .innerJoin(
                  processInstances,
                  eq(processInstances.id, processPhases.processInstanceId),
                )
                .where(inArray(processInstances.profileId, this.profileIds)),
            ),
          ),
        );
    }
  }
}

describe('smsBallot', () => {
  it('adds picks in order, prices them, and reports the remaining budget', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsBallotFixture(task.id, onTestFinished);
    const { instanceId, instanceProfileId, codes } =
      await fixture.createVotingInstance({
        proposals: [100, 250],
        votingRules: { voterBudget: 1000 },
      });
    const voter = await fixture.addVoter(instanceProfileId);
    const key = { authUserId: voter.authUserId, instanceId };

    const added = await addSmsBallotPicks({ ...key, codes });

    expect(added.hadPicks).toBe(false);
    expect(added.results).toEqual([
      {
        status: 'added',
        position: 1,
        pick: expect.objectContaining({ code: codes[0], cost: 100 }),
      },
      {
        status: 'added',
        position: 2,
        pick: expect.objectContaining({ code: codes[1], cost: 250 }),
      },
    ]);
    expect(added.summary).toMatchObject({
      budget: 1000,
      allocated: 350,
      remaining: 650,
    });
    expect(added.summary.picks.map((pick) => pick.code)).toEqual(codes);

    const summary = await summarizeSmsBallot(key);
    expect(summary).toEqual(added.summary);
  });

  it('reports a duplicate with its position and an unknown code as unknown', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsBallotFixture(task.id, onTestFinished);
    const { instanceId, instanceProfileId, codes } =
      await fixture.createVotingInstance({ proposals: [100] });
    const voter = await fixture.addVoter(instanceProfileId);
    const key = { authUserId: voter.authUserId, instanceId };
    const code = codes[0];
    if (code === undefined) {
      throw new Error('Seeding produced no code');
    }

    await addSmsBallotPicks({ ...key, codes: [code] });
    const again = await addSmsBallotPicks({ ...key, codes: [code, 999_999] });

    expect(again.hadPicks).toBe(true);
    expect(again.results).toEqual([
      {
        status: 'duplicate',
        position: 1,
        pick: expect.objectContaining({ code }),
      },
      { status: 'unknown', code: 999_999 },
    ]);
  });

  it('refuses a pick past maxVotesPerMember and one past the budget', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsBallotFixture(task.id, onTestFinished);
    const { instanceId, instanceProfileId, codes } =
      await fixture.createVotingInstance({
        proposals: [600, 500, 100],
        votingRules: { voterBudget: 1000, maxVotesPerMember: 2 },
      });
    const voter = await fixture.addVoter(instanceProfileId);
    const key = { authUserId: voter.authUserId, instanceId };

    const outcome = await addSmsBallotPicks({ ...key, codes });

    expect(outcome.results.map((result) => result.status)).toEqual([
      'added',
      'over_budget',
      'added',
    ]);
    expect(outcome.summary.allocated).toBe(700);

    const fourth = await addSmsBallotPicks({ ...key, codes: [codes[1] ?? 0] });
    expect(fourth.results[0]).toMatchObject({
      status: 'limit_reached',
      limit: 2,
    });
  });

  it('removes a pick by code and reports a missing code as not on the ballot', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsBallotFixture(task.id, onTestFinished);
    const { instanceId, instanceProfileId, codes } =
      await fixture.createVotingInstance({
        proposals: [100, 250],
        votingRules: { voterBudget: 1000 },
      });
    const voter = await fixture.addVoter(instanceProfileId);
    const key = { authUserId: voter.authUserId, instanceId };
    await addSmsBallotPicks({ ...key, codes });
    const code = codes[0];
    if (code === undefined) {
      throw new Error('Seeding produced no code');
    }

    const removed = await removeSmsBallotPick({ ...key, code });

    expect(removed.change).toEqual({
      status: 'removed',
      position: 1,
      pick: expect.objectContaining({ code, cost: null }),
    });
    expect(removed.summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);
    expect(removed.summary.allocated).toBe(250);

    const missing = await removeSmsBallotPick({ ...key, code: 999_999 });
    expect(missing.change).toEqual({ status: 'not_on_ballot', code: 999_999 });
    expect(missing.summary.picks.map((pick) => pick.code)).toEqual([codes[1]]);
  });

  it('moves a pick to a clamped position and returns the new order', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsBallotFixture(task.id, onTestFinished);
    const { instanceId, instanceProfileId, codes } =
      await fixture.createVotingInstance({
        proposals: [100, 250, 400],
        votingRules: { voterBudget: 1000, ranked: true },
      });
    const voter = await fixture.addVoter(instanceProfileId);
    const key = { authUserId: voter.authUserId, instanceId };
    await addSmsBallotPicks({ ...key, codes });
    const lastCode = codes[2];
    if (lastCode === undefined) {
      throw new Error('Seeding produced no code');
    }

    const moved = await moveSmsBallotPick({
      ...key,
      code: lastCode,
      position: 1,
    });

    expect(moved.change).toMatchObject({ status: 'moved', position: 1 });
    expect(moved.summary.picks.map((pick) => pick.code)).toEqual([
      codes[2],
      codes[0],
      codes[1],
    ]);

    const clamped = await moveSmsBallotPick({
      ...key,
      code: lastCode,
      position: 99,
    });
    expect(clamped.change).toMatchObject({ status: 'moved', position: 3 });

    const missing = await moveSmsBallotPick({
      ...key,
      code: 999_999,
      position: 1,
    });
    expect(missing.change).toEqual({ status: 'not_on_ballot', code: 999_999 });
  });
});
