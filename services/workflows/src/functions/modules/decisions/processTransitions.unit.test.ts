import { InngestTestEngine } from '@inngest/test';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@op/analytics', () => ({
  flushAnalytics: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@op/common', () => ({
  processDecisionsTransitions: vi.fn(async () => ({
    processed: 2,
    failed: 0,
    errors: [],
  })),
  completeEndedDecisions: vi.fn(async () => ({
    completed: 1,
    failed: 1,
    errors: [{ processInstanceId: 'instance-1', error: 'boom' }],
  })),
}));

import { processTransitions } from './processTransitions';

describe('processTransitions', () => {
  it('runs the completion sweep after phase advancement and returns both results', async () => {
    const { result, error } = await new InngestTestEngine({
      function: processTransitions,
    }).execute({ events: [{ name: 'cron', data: {} }] });

    expect(error).toBeUndefined();
    expect(result).toEqual({
      processed: 2,
      failed: 0,
      errors: [],
      completedDecisions: 1,
      completionFailed: 1,
      completionErrors: [{ processInstanceId: 'instance-1', error: 'boom' }],
    });
  });
});
