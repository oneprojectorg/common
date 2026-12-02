import { InngestTestEngine } from '@inngest/test';
import { parsePhoneNumber } from '@op/common';
import { inngest } from '@op/events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { memoryGeocoder } from '../../../testing/mocks/geocoder';
import { resetRecordedSms } from '../../../testing/mocks/sms';
import { SmsCommandFixture } from '../../../testing/smsCommandFixture';
import { smsInboundEvent } from '../../../testing/smsInboundEvent';
import { handleSMSCommand } from './handleSMSCommand';

// Every step boundary is one Inngest HTTP re-invocation of the api app in
// production. The reads behind the steps cost 1-6 ms (smsPipeline.bench.ts);
// a boundary costs ~0.1-4 s on a cold deployment. The boundary count is
// therefore the dominant, deterministic term in SMS reply latency. These
// tests pin that count per command so a change cannot add a roundtrip
// unnoticed.

const NUMBERS = {
  infoHelp: '+15005550300',
  showSlug: '+15005550301',
  showBare: '+15005550302',
  voteNoRule: '+15005550303',
  list: '+15005550304',
  pick: '+15005550305',
  remove: '+15005550306',
  submit: '+15005550307',
} as const;

const LINES = {
  showSlug: '+16145550301',
  voteNoRule: '+16145550303',
  list: '+16145550304',
  pick: '+16145550305',
  remove: '+16145550306',
  submit: '+16145550307',
} as const;

const PROPOSALS = [
  { title: 'Crosswalk lighting', budget: 85_000 },
  { title: 'Protected bike lane', budget: 310_000 },
];

const executedSteps = async (
  event: ReturnType<typeof smsInboundEvent>,
): Promise<string[]> => {
  const t = new InngestTestEngine({ function: handleSMSCommand });
  const { ctx } = await t.execute({ events: [event] });
  const ids = ctx.step.run.mock.calls.map((call) => String(call[0]));
  return [...new Set(ids)].sort();
};

const seed = async (
  fixture: SmsCommandFixture,
  {
    phone,
    line,
    name,
  }: {
    phone: string;
    line?: string;
    name: string;
  },
) => {
  const member = await fixture.createPhoneOnlyAccount(parsePhoneNumber(phone));
  const created = await fixture.createVotingInstance({
    owner: member,
    name,
    proposalTitles: PROPOSALS,
    votingRules: {
      voterBudget: 1_000_000,
      maxVotesPerMember: 10,
      ranked: true,
    },
  });
  await fixture.addMember(created.instanceProfileId, member);
  if (line) {
    await fixture.bindLine(created.instanceId, parsePhoneNumber(line));
  }
  return { member, ...created };
};

beforeEach(() => {
  resetRecordedSms();
  memoryGeocoder.reset();
  vi.spyOn(inngest, 'send').mockResolvedValue({ ids: [] });
});

describe('step budget per SMS command', () => {
  it('INFO-HELP runs 2 steps', async ({ task, onTestFinished }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await fixture.createPhoneOnlyAccount(parsePhoneNumber(NUMBERS.infoHelp));

    const steps = await executedSteps(
      smsInboundEvent({ from: NUMBERS.infoHelp, keyword: 'info-help' }),
    );

    expect(steps).toEqual(['resolve-context', 'send-command-list']);
  });

  it('SHOW with a slug runs 3 steps', async ({ task, onTestFinished }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    const { slug } = await seed(fixture, {
      phone: NUMBERS.showSlug,
      line: LINES.showSlug,
      name: `Budget ${task.id}`,
    });

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.showSlug,
        to: LINES.showSlug,
        keyword: 'show',
        argument: slug,
      }),
    );

    expect(steps).toEqual([
      'describe-decision',
      'resolve-context',
      'send-decision-reply',
    ]);
  });

  it('bare SHOW runs 3 steps', async ({ task, onTestFinished }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.showBare,
      name: `Budget ${task.id}`,
    });

    const steps = await executedSteps(
      smsInboundEvent({ from: NUMBERS.showBare, keyword: 'show' }),
    );

    expect(steps).toEqual([
      'list-decisions',
      'resolve-context',
      'send-decision-list',
    ]);
  });

  it('LIST on a line runs 3 steps', async ({ task, onTestFinished }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.list,
      line: LINES.list,
      name: `Budget ${task.id}`,
    });

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.list,
        to: LINES.list,
        keyword: 'list',
      }),
    );

    expect(steps).toEqual([
      'resolve-ballot-summary',
      'resolve-context',
      'send-ballot',
    ]);
  });

  it('VOTE without an enrolment rule runs 3 steps', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.voteNoRule,
      line: LINES.voteNoRule,
      name: `Budget ${task.id}`,
    });

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.voteNoRule,
        to: LINES.voteNoRule,
        keyword: 'vote',
      }),
    );

    expect(steps).toEqual([
      'resolve-context',
      'resolve-vote-context',
      'send-no-enrolment-needed',
    ]);
  });

  it('a texted proposal code runs 3 steps', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.pick,
      line: LINES.pick,
      name: `Budget ${task.id}`,
    });

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.pick,
        to: LINES.pick,
        body: '101',
      }),
    );

    expect(steps).toEqual(['apply-picks', 'resolve-context', 'send-picks']);
  });

  it('REMOVE of a picked code runs 3 steps', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.remove,
      line: LINES.remove,
      name: `Budget ${task.id}`,
    });
    await executedSteps(
      smsInboundEvent({ from: NUMBERS.remove, to: LINES.remove, body: '101' }),
    );

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.remove,
        to: LINES.remove,
        keyword: 'remove',
        argument: '101',
        messageSid: `SM-${NUMBERS.remove}-remove`,
      }),
    );

    expect(steps).toEqual([
      'remove-ballot-pick',
      'resolve-context',
      'send-pick-removed',
    ]);
  });

  it('SUBMIT of a drafted ballot runs 3 steps', async ({
    task,
    onTestFinished,
  }) => {
    const fixture = new SmsCommandFixture(task.id, onTestFinished);
    await seed(fixture, {
      phone: NUMBERS.submit,
      line: LINES.submit,
      name: `Budget ${task.id}`,
    });
    await executedSteps(
      smsInboundEvent({ from: NUMBERS.submit, to: LINES.submit, body: '101' }),
    );

    const steps = await executedSteps(
      smsInboundEvent({
        from: NUMBERS.submit,
        to: LINES.submit,
        keyword: 'submit',
        messageSid: `SM-${NUMBERS.submit}-submit`,
      }),
    );

    expect(steps).toEqual([
      'resolve-context',
      'send-ballot-submitted',
      'submit-ballot',
    ]);
  });
});
