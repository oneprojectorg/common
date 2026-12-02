import { afterEach, describe, expect, it, vi } from 'vitest';

import { aliasSmsSignup, smsAnalyticsDistinctId, trackSmsEvent } from './sms';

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
});
