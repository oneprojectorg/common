import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  aliasSmsSignup,
  captureSmsEvent,
  captureSmsSignupAlias,
  flushSmsAnalytics,
  smsAnalyticsDistinctId,
  trackSmsEvent,
} from './sms';

const { capture, alias, flush } = vi.hoisted(() => ({
  capture: vi.fn(),
  alias: vi.fn(),
  flush: vi.fn(async () => {}),
}));

vi.mock('./client', () => ({
  default: () => ({ capture, alias, flush }),
}));

const PHONE = '+15005550006';
const SECRET = 'test-sms-analytics-secret';

afterEach(() => {
  capture.mockReset();
  alias.mockReset();
  flush.mockClear();
  vi.unstubAllEnvs();
});

describe('smsAnalyticsDistinctId', () => {
  it('given no secret, when asked for an id, then it returns null', () => {
    expect(smsAnalyticsDistinctId(PHONE)).toBeNull();
  });

  it('given a secret, when asked for an id, then it returns a stable pseudonym', () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', SECRET);

    const id = smsAnalyticsDistinctId(PHONE);

    expect(id).toMatch(/^sms:[0-9a-f]{64}$/);
    expect(id).toBe(smsAnalyticsDistinctId(PHONE));
    expect(id).not.toContain('5005550006');
  });

  it('given two phones, when hashed, then the ids differ', () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', SECRET);

    expect(smsAnalyticsDistinctId(PHONE)).not.toBe(
      smsAnalyticsDistinctId('+15005550007'),
    );
  });

  it('given an empty phone, when hashed, then it returns null', () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', SECRET);

    expect(smsAnalyticsDistinctId('')).toBeNull();
  });
});

describe('trackSmsEvent', () => {
  it('given a distinct id, when tracked, then it captures and flushes', async () => {
    await trackSmsEvent({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      properties: { decision: 'columbus', known_sender: true },
    });

    expect(capture).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      properties: { decision: 'columbus', known_sender: true },
    });
    expect(flush).toHaveBeenCalled();
  });

  it('given no distinct id, when tracked, then it drops the event', async () => {
    await trackSmsEvent({
      distinctId: null,
      event: 'sms_inbound_received',
    });

    expect(capture).not.toHaveBeenCalled();
  });

  it('given a capture failure, when tracked, then it does not throw', async () => {
    capture.mockImplementationOnce(() => {
      throw new Error('posthog down');
    });

    await expect(
      trackSmsEvent({ distinctId: 'user-1', event: 'sms_reply_sent' }),
    ).resolves.toBeUndefined();
  });

  it('given a flush failure, when tracked, then it does not throw', async () => {
    flush.mockRejectedValueOnce(new Error('posthog down'));

    await expect(
      trackSmsEvent({ distinctId: 'user-1', event: 'sms_reply_sent' }),
    ).resolves.toBeUndefined();
  });

  it('given a dedupe key, when tracked twice, then both captures share one uuid', async () => {
    await trackSmsEvent({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      dedupeKey: 'SM123:sms_inbound_received',
    });
    await trackSmsEvent({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      dedupeKey: 'SM123:sms_inbound_received',
    });

    const [first, second] = capture.mock.calls.map(([message]) => message);
    expect(first.uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(second.uuid).toBe(first.uuid);
  });

  it('given two dedupe keys, when tracked, then the uuids differ', async () => {
    await trackSmsEvent({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      dedupeKey: 'SM123:sms_inbound_received',
    });
    await trackSmsEvent({
      distinctId: 'user-1',
      event: 'sms_opt_out',
      dedupeKey: 'SM123:sms_opt_out',
    });

    const [first, second] = capture.mock.calls.map(([message]) => message);
    expect(second.uuid).not.toBe(first.uuid);
  });

  it('given no dedupe key, when tracked, then no uuid is sent', async () => {
    await trackSmsEvent({ distinctId: 'user-1', event: 'sms_reply_sent' });

    expect(capture.mock.calls[0]?.[0]).not.toHaveProperty('uuid');
  });

  it('given a hung flush, when tracked, then it returns at the deadline', async () => {
    vi.useFakeTimers();
    try {
      flush.mockImplementationOnce(() => new Promise<void>(() => {}));

      let settled = false;
      const tracked = trackSmsEvent({
        distinctId: 'user-1',
        event: 'sms_reply_sent',
      }).then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(999);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await tracked;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('aliasSmsSignup', () => {
  it('given a phone pseudonym, when aliased, then the account becomes the person', async () => {
    await aliasSmsSignup({
      authUserId: 'user-1',
      phoneDistinctId: 'sms:abc123',
    });

    expect(alias).toHaveBeenCalledWith({
      distinctId: 'user-1',
      alias: 'sms:abc123',
    });
    expect(flush).toHaveBeenCalled();
  });

  it('given no phone pseudonym, when aliased, then it does nothing', async () => {
    await aliasSmsSignup({ authUserId: 'user-1', phoneDistinctId: null });

    expect(alias).not.toHaveBeenCalled();
  });

  it('given an alias failure, when aliased, then it does not throw', async () => {
    alias.mockImplementationOnce(() => {
      throw new Error('posthog down');
    });

    await expect(
      aliasSmsSignup({ authUserId: 'user-1', phoneDistinctId: 'sms:abc123' }),
    ).resolves.toBeUndefined();
  });

  it('given a hung flush, when aliased, then it returns at the deadline', async () => {
    vi.useFakeTimers();
    try {
      flush.mockImplementationOnce(() => new Promise<void>(() => {}));

      let settled = false;
      const aliased = aliasSmsSignup({
        authUserId: 'user-1',
        phoneDistinctId: 'sms:abc123',
      }).then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(1000);
      await aliased;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('captureSmsEvent', () => {
  it('given a distinct id, when captured, then it queues without flushing', () => {
    captureSmsEvent({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      properties: { decision: 'columbus' },
      dedupeKey: 'SM1:sms_inbound_received',
    });

    expect(capture).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'sms_inbound_received',
      properties: { decision: 'columbus' },
      uuid: expect.any(String),
    });
    expect(flush).not.toHaveBeenCalled();
  });

  it('given no distinct id, when captured, then it drops the event', () => {
    captureSmsEvent({ distinctId: null, event: 'sms_inbound_received' });

    expect(capture).not.toHaveBeenCalled();
  });

  it('given a capture failure, when captured, then it does not throw', () => {
    capture.mockImplementationOnce(() => {
      throw new Error('posthog down');
    });

    expect(() =>
      captureSmsEvent({ distinctId: 'user-1', event: 'sms_inbound_received' }),
    ).not.toThrow();
  });
});

describe('captureSmsSignupAlias', () => {
  it('given a phone pseudonym, when captured, then it queues without flushing', () => {
    captureSmsSignupAlias({
      authUserId: 'user-1',
      phoneDistinctId: 'sms:abc123',
    });

    expect(alias).toHaveBeenCalledWith({
      distinctId: 'user-1',
      alias: 'sms:abc123',
    });
    expect(flush).not.toHaveBeenCalled();
  });

  it('given no phone pseudonym, when captured, then it does nothing', () => {
    captureSmsSignupAlias({ authUserId: 'user-1', phoneDistinctId: null });

    expect(alias).not.toHaveBeenCalled();
  });
});

describe('flushSmsAnalytics', () => {
  it('when flushed, then every queued capture rides one flush', async () => {
    captureSmsEvent({ distinctId: 'user-1', event: 'sms_command_parsed' });
    captureSmsEvent({ distinctId: 'user-1', event: 'sms_reply_sent' });

    await flushSmsAnalytics();

    expect(capture).toHaveBeenCalledTimes(2);
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('given a hung flush, when flushed, then it returns at the deadline', async () => {
    vi.useFakeTimers();
    try {
      flush.mockImplementationOnce(() => new Promise<void>(() => {}));

      let settled = false;
      const flushed = flushSmsAnalytics().then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(1000);
      await flushed;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
