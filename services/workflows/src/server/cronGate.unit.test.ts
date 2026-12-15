import { Events, inngest } from '@op/events';
import { describe, expect, it } from 'vitest';

import { selectFunctions } from './cronGate';

const cronFn = inngest.createFunction(
  { id: 'cron-probe' },
  { cron: '*/5 * * * *' },
  async () => null,
);

const eventFn = inngest.createFunction(
  { id: 'event-probe' },
  { event: Events.proposalCommentPosted.name },
  async () => null,
);

const select = (env: Parameters<typeof selectFunctions>[1]) =>
  selectFunctions([cronFn, eventFn], env);

describe('selectFunctions', () => {
  it('registers crons on a production deployment', () => {
    expect(
      select({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }),
    ).toEqual([cronFn, eventFn]);
  });

  it('registers crons on the app-dev deployment of the dev branch', () => {
    expect(
      select({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'dev' }),
    ).toEqual([cronFn, eventFn]);
  });

  it('leaves crons out when VERCEL_ENV is missing', () => {
    expect(select({})).toEqual([eventFn]);
  });

  it('registers crons without VERCEL_ENV when the run opts in', () => {
    expect(select({ INNGEST_CRONS_ENABLED: 'true' })).toEqual([
      cronFn,
      eventFn,
    ]);
  });

  it('leaves crons out of a preview deployment that did not opt in', () => {
    expect(
      select({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'issue-123' }),
    ).toEqual([eventFn]);
  });

  it('leaves crons out of the staging branch unless it opts in', () => {
    expect(
      select({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'staging' }),
    ).toEqual([eventFn]);
  });

  it('registers crons on a preview deployment that opted in', () => {
    expect(
      select({
        VERCEL_ENV: 'preview',
        VERCEL_GIT_COMMIT_REF: 'issue-123',
        INNGEST_CRONS_ENABLED: 'true',
      }),
    ).toEqual([cronFn, eventFn]);
  });

  it('treats any opt-in value other than true as off', () => {
    expect(
      select({
        VERCEL_ENV: 'preview',
        VERCEL_GIT_COMMIT_REF: 'issue-123',
        INNGEST_CRONS_ENABLED: '1',
      }),
    ).toEqual([eventFn]);
  });
});
