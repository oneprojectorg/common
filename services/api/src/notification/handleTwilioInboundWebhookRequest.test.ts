import { smsAnalyticsDistinctId } from '@op/analytics/sms';
import {
  findDecisionPhoneNumber,
  parsePhoneNumber,
  setUserLocale,
  smsCommandAckMessage,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { createDecisionPhoneNumber } from '@op/common/testing/data';
import { TestPhoneAuthDataManager } from '@op/common/testing/helpers';
// The ack-sending cases force flags on through NEXT_PUBLIC_E2E rather than
// this spy; that path never reaches the flag cache, so no test can serve
// another test a cached answer.
import { mockIncrementWithStatus } from '@op/common/testing/mocks/cache';
import {
  mockAlias,
  mockCapture,
  mockFlush,
  mockGetAllFlags,
} from '@op/common/testing/mocks/posthog';
import {
  SMS_RATE_LIMIT_PER_NUMBER,
  SMS_RATE_LIMIT_WINDOW_SECONDS,
} from '@op/core/sms';
import { db } from '@op/db/client';
import { Events, inngest } from '@op/events';
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleTwilioInboundWebhookRequest } from './handleTwilioInboundWebhookRequest';

vi.mock('@op/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@op/common')>();
  return {
    ...actual,
    findDecisionPhoneNumber: vi.fn(actual.findDecisionPhoneNumber),
  };
});

const AUTH_TOKEN = 'test-auth-token';
const URL = 'https://example.org/api/v1/notifications/twilio/inbound';
const MESSAGE_PARAMS = {
  From: '+15005550006',
  To: '+16145550100',
  Body: 'YES',
  MessageSid: 'SM456',
};

const signTwilioRequest = (
  authToken: string,
  url: string,
  params: Record<string, string>,
): string => {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac('sha1', authToken)
    .update(Buffer.from(data, 'utf-8'))
    .digest('base64');
};

const rawBodyOf = (params: Record<string, string>): string =>
  new URLSearchParams(params).toString();

afterEach(() => {
  delete process.env.TWILIO_AUTH_TOKEN;
  vi.unstubAllEnvs();
});

describe('handleTwilioInboundWebhookRequest', () => {
  it('accepts a validly signed message and forwards it to Inngest', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const rawBody = rawBodyOf(MESSAGE_PARAMS);
    const signature = signTwilioRequest(AUTH_TOKEN, URL, MESSAGE_PARAMS);

    const result = await handleTwilioInboundWebhookRequest({
      rawBody,
      signature,
      url: URL,
    });

    expect(result).toEqual({
      status: 200,
      body: '<Response></Response>',
    });
    expect(inngest.send).toHaveBeenCalledWith({
      id: 'sms-inbound-SM456',
      name: Events.smsInboundReceived.name,
      data: {
        from: '+15005550006',
        messageSid: 'SM456',
        code: null,
        keyword: null,
        argument: null,
        to: '+16145550100',
        body: 'YES',
        authUserId: null,
      },
    });
  });

  it('given a reply that is a code typed with spaces, when forwarded, then the event carries the digits and no command', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: ' 234 567 ' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const result = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(result).toEqual({
      status: 200,
      body: '<Response></Response>',
    });
    expect(inngest.send).toHaveBeenCalledWith({
      id: 'sms-inbound-SM456',
      name: Events.smsInboundReceived.name,
      data: {
        from: '+15005550006',
        messageSid: 'SM456',
        code: '234567',
        keyword: null,
        argument: null,
        to: '+16145550100',
        body: ' 234 567 ',
        authUserId: null,
      },
    });
  });

  it('given a text from a confirmed number, when forwarded, then the event carries the account at receipt', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550777');
    testData.cleanupByPhoneOnFinish(phone);
    const authUserId = await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'LIST' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ from: phone, authUserId }),
      }),
    );
  });

  it('given a slow command from a confirmed number, when handled, then the reply acknowledges while the answer is prepared', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550771');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'VOTE' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({
      status: 200,
      body: '<Response><Message>Just a moment...</Message></Response>',
    });
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ keyword: 'vote' }),
      }),
    );
  });

  it('given a slow command from a member whose language is Spanish, then the acknowledgement arrives in Spanish', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550792');
    testData.cleanupByPhoneOnFinish(phone);
    const authUserId = await testData.createUser({ phone, confirmed: true });
    await setUserLocale({ authUserId, locale: 'es' });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'VOTE' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({
      status: 200,
      body: '<Response><Message>Un momento...</Message></Response>',
    });
  });

  it('given proposal codes from a confirmed number, when handled, then the reply acknowledges', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550772');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: '101 102' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.body).toBe(
      '<Response><Message>Just a moment...</Message></Response>',
    );
  });

  it('given free text from a confirmed number, when handled, then the reply stays empty', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550773');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'hello there' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
  });

  it(
    'given the sms-commands flag is off, when a confirmed number texts a command, then the reply stays empty',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
      vi.stubEnv('NEXT_PUBLIC_E2E', 'false');
      const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
      const phone = parsePhoneNumber('+15005550774');
      testData.cleanupByPhoneOnFinish(phone);
      await testData.createUser({ phone, confirmed: true });
      const params = { ...MESSAGE_PARAMS, From: phone, Body: 'VOTE' };
      const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

      const response = await handleTwilioInboundWebhookRequest({
        rawBody: rawBodyOf(params),
        signature,
        url: URL,
      });

      expect(response).toEqual({ status: 200, body: '<Response></Response>' });
      expect(mockGetAllFlags).toHaveBeenCalled();
    },
  );

  it(
    'given the flag lookup fails, when a confirmed number texts a command, then no ack promises a reply',
    { concurrent: false },
    async ({ task, onTestFinished }) => {
      process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
      vi.stubEnv('NEXT_PUBLIC_E2E', 'false');
      mockGetAllFlags.mockRejectedValueOnce(new Error('posthog down'));
      const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
      const phone = parsePhoneNumber('+15005550775');
      testData.cleanupByPhoneOnFinish(phone);
      await testData.createUser({ phone, confirmed: true });
      const params = { ...MESSAGE_PARAMS, From: phone, Body: 'VOTE' };
      const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

      const response = await handleTwilioInboundWebhookRequest({
        rawBody: rawBodyOf(params),
        signature,
        url: URL,
      });

      expect(response).toEqual({ status: 200, body: '<Response></Response>' });
      expect(mockGetAllFlags).toHaveBeenCalledTimes(1);
    },
  );

  it('given the quick help keyword from a confirmed number, when handled, then the webhook returns the command list itself', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550776');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'info-help' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatch(/^<Response><Message>Commands:/);
    expect(response.body).toContain('SHOW [name]');
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given the quick help keyword from a member whose language is Spanish, when handled, then the webhook returns the command list in Spanish', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550793');
    testData.cleanupByPhoneOnFinish(phone);
    const authUserId = await testData.createUser({ phone, confirmed: true });
    await setUserLocale({ authUserId, locale: 'es' });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'info-help' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatch(/^<Response><Message>Comandos:/);
    expect(response.body).toContain('SHOW [nombre]');
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given INFO from a member whose language is Spanish, when handled, then the webhook acknowledges and leaves it to the pipeline, which translates proposal content', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550794');
    testData.cleanupByPhoneOnFinish(phone);
    const authUserId = await testData.createUser({ phone, confirmed: true });
    await setUserLocale({ authUserId, locale: 'es' });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'INFO 101' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({
      status: 200,
      body: `<Response><Message>${smsCommandAckMessage('es')}</Message></Response>`,
    });
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ keyword: 'info', argument: '101' }),
      }),
    );
  });

  it('given LIST from a confirmed number, when handled, then it acknowledges and forwards because the summary cleanup may write the draft', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550778');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'LIST' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({
      status: 200,
      body: '<Response><Message>Just a moment...</Message></Response>',
    });
    expect(inngest.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ keyword: 'list' }),
      }),
    );
  });

  it('given free text from a confirmed number with the flag on, when handled, then the webhook returns the help reply itself', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550779');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'hello there' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toContain('we didn&apos;t understand that');
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given a language menu digit from a confirmed number with the flag on, when handled, then the webhook leaves it to the pipeline', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550791');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: '2' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).not.toContain('we didn&apos;t understand that');
    expect(inngest.send).toHaveBeenCalledTimes(1);
  });

  it('given SHOW and an unknown slug with markup characters, when handled, then the echoed slug is XML-escaped', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550781');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'SHOW a&b<c' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toContain('a&amp;b&lt;c');
    expect(response.body).not.toContain('a&b<c');
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given a read command over the per-number budget, when handled, then the webhook sends no reply and the pipeline gets the event', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550782');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    mockIncrementWithStatus.mockResolvedValueOnce({
      status: 'ok',
      count: SMS_RATE_LIMIT_PER_NUMBER + 1,
    });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'LIST' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
    expect(inngest.send).toHaveBeenCalledOnce();
    expect(mockIncrementWithStatus).toHaveBeenCalledWith({
      key: `sms-webhook-rate/${phone}`,
      ttlSeconds: SMS_RATE_LIMIT_WINDOW_SECONDS,
    });
  });

  it('given a mutation over the per-number budget, when handled, then no acknowledgment goes out and the pipeline gets the event', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550783');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    mockIncrementWithStatus.mockResolvedValueOnce({
      status: 'ok',
      count: SMS_RATE_LIMIT_PER_NUMBER + 1,
    });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'SUBMIT' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
    expect(inngest.send).toHaveBeenCalledOnce();
  });

  it('given the counter errors, when handled, then the webhook stays quiet and the pipeline answers', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550784');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    mockIncrementWithStatus.mockResolvedValueOnce({ status: 'error' });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'LIST' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
    expect(inngest.send).toHaveBeenCalledOnce();
  });

  it('given the decision-line lookup fails, when a read command arrives, then the pipeline answers it', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550786');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    mockIncrementWithStatus.mockResolvedValueOnce({ status: 'ok', count: 1 });
    vi.mocked(findDecisionPhoneNumber).mockRejectedValueOnce(
      new Error('database unavailable'),
    );
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'SHOW' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toBe(
      `<Response><Message>${smsCommandAckMessage('en')}</Message></Response>`,
    );
    expect(inngest.send).toHaveBeenCalledOnce();
  });

  it('given a read command under the per-number budget, when handled, then the webhook still answers it', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550785');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    mockIncrementWithStatus.mockResolvedValueOnce({ status: 'ok', count: 1 });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'info-help' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatch(/^<Response><Message>Commands:/);
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given the language keyword from a confirmed number, when handled, then the reply stays empty', async ({
    task,
    onTestFinished,
  }) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550778');
    testData.cleanupByPhoneOnFinish(phone);
    await testData.createUser({ phone, confirmed: true });
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'language' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
  });

  it('given a slow command from an unknown number, when handled, then the reply stays empty because signup answers it', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: 'VOTE' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
  });

  it('given a text that was the retired JOIN keyword, when forwarded, then the event carries no keyword and keeps the text', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: ' Join! ' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith({
      id: 'sms-inbound-SM456',
      name: Events.smsInboundReceived.name,
      data: {
        from: '+15005550006',
        messageSid: 'SM456',
        code: null,
        keyword: null,
        argument: null,
        to: '+16145550100',
        body: ' Join! ',
        authUserId: null,
      },
    });
  });

  it('given a text that is SHOW and a decision slug, when forwarded, then the event carries the keyword and the slug lowercased', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: 'Show Columbus' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(inngest.send).toHaveBeenCalledWith({
      id: 'sms-inbound-SM456',
      name: Events.smsInboundReceived.name,
      data: {
        from: '+15005550006',
        messageSid: 'SM456',
        code: null,
        keyword: 'show',
        argument: 'columbus',
        to: '+16145550100',
        body: 'Show Columbus',
        authUserId: null,
      },
    });
  });

  it('given Twilio tags the message as a STOP opt-out, when handled, then it is acknowledged and not forwarded because Twilio answers it', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: 'STOP', OptOutType: 'STOP' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given a HELP text that Twilio did not tag, when handled, then it is still not forwarded so the member gets one help reply, not two', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { ...MESSAGE_PARAMS, Body: 'Help?' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response).toEqual({ status: 200, body: '<Response></Response>' });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('rejects a request with no signature and does not forward it', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const rawBody = rawBodyOf(MESSAGE_PARAMS);

    const result = await handleTwilioInboundWebhookRequest({
      rawBody,
      signature: undefined,
      url: URL,
    });

    expect(result).toEqual({ status: 401 });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('rejects a message whose body was tampered with after signing', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const signature = signTwilioRequest(AUTH_TOKEN, URL, MESSAGE_PARAMS);
    const tamperedBody = rawBodyOf({
      ...MESSAGE_PARAMS,
      Body: 'something else',
    });

    const result = await handleTwilioInboundWebhookRequest({
      rawBody: tamperedBody,
      signature,
      url: URL,
    });

    expect(result).toEqual({ status: 401 });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given a validly signed message with no MessageSid, when handled, then it rejects the request without forwarding it', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const params = { From: '+15005550006', Body: 'YES', MessageSid: '' };
    const rawBody = rawBodyOf(params);
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const result = await handleTwilioInboundWebhookRequest({
      rawBody,
      signature,
      url: URL,
    });

    expect(result).toEqual({ status: 400 });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given Twilio retries the same message, when handled twice, then both forwards carry the same id so Inngest dedupes them', async () => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    const rawBody = rawBodyOf(MESSAGE_PARAMS);
    const signature = signTwilioRequest(AUTH_TOKEN, URL, MESSAGE_PARAMS);

    await handleTwilioInboundWebhookRequest({ rawBody, signature, url: URL });
    await handleTwilioInboundWebhookRequest({ rawBody, signature, url: URL });

    expect(inngest.send).toHaveBeenCalledTimes(2);
    expect(inngest.send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ id: 'sms-inbound-SM456' }),
    );
    expect(inngest.send).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ id: 'sms-inbound-SM456' }),
    );
  });

  it('reports misconfiguration rather than forwarding when TWILIO_AUTH_TOKEN is unset', async () => {
    delete process.env.TWILIO_AUTH_TOKEN;
    const rawBody = rawBodyOf(MESSAGE_PARAMS);

    const result = await handleTwilioInboundWebhookRequest({
      rawBody,
      signature: 'irrelevant',
      url: URL,
    });

    expect(result).toEqual({ status: 503 });
    expect(inngest.send).not.toHaveBeenCalled();
  });
});

describe('handleTwilioInboundWebhookRequest analytics', () => {
  const HMAC_SECRET = 'test-sms-analytics-secret';

  const handle = async (params: Record<string, string>) => {
    process.env.TWILIO_AUTH_TOKEN = AUTH_TOKEN;
    return handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature: signTwilioRequest(AUTH_TOKEN, URL, params),
      url: URL,
    });
  };

  it('given an unknown sender, when a message arrives, then sms_inbound_received is captured under a phone pseudonym', async () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);

    await handle(MESSAGE_PARAMS);

    const pseudonym = smsAnalyticsDistinctId(MESSAGE_PARAMS.From!);
    expect(pseudonym).toMatch(/^sms:/);
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: pseudonym,
      event: 'sms_inbound_received',
      properties: {
        decision: null,
        known_sender: false,
        carrier_keyword: null,
      },
      uuid: expect.any(String),
    });
    expect(mockFlush).toHaveBeenCalled();
  });

  it('given Inngest refuses the event, when the route fails, then the captures still flush', async () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);
    vi.mocked(inngest.send).mockRejectedValueOnce(new Error('inngest outage'));

    await expect(handle(MESSAGE_PARAMS)).rejects.toThrow('inngest outage');

    expect(mockCapture).toHaveBeenCalled();
    expect(mockFlush).toHaveBeenCalled();
  });

  it('given Twilio retries the same message, when captured twice, then both captures share one uuid', async () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);

    await handle(MESSAGE_PARAMS);
    await handle(MESSAGE_PARAMS);

    const uuids = mockCapture.mock.calls
      .map(([message]) => (message as { uuid?: string }).uuid)
      .filter((uuid): uuid is string => typeof uuid === 'string');
    expect(uuids).toHaveLength(2);
    expect(uuids[1]).toBe(uuids[0]);
  });

  it('given a confirmed sender, when a message arrives, then the capture uses the account id', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);
    const testData = new TestPhoneAuthDataManager(task.id, onTestFinished);
    const phone = parsePhoneNumber('+15005550778');
    testData.cleanupByPhoneOnFinish(phone);
    const authUserId = await testData.createUser({ phone, confirmed: true });

    await handle({ ...MESSAGE_PARAMS, From: phone });

    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: authUserId,
      event: 'sms_inbound_received',
      properties: {
        decision: null,
        known_sender: true,
        carrier_keyword: null,
      },
      uuid: expect.any(String),
    });
    // The confirmed account never ran SMS signup, so this inbound text is
    // what links its phone pseudonym to the account person.
    expect(mockAlias).toHaveBeenCalledWith({
      distinctId: authUserId,
      alias: smsAnalyticsDistinctId(phone),
    });
  });

  it('given a STOP text, when handled, then sms_opt_out is captured and nothing is forwarded', async () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);

    await handle({ ...MESSAGE_PARAMS, Body: 'STOP', OptOutType: 'STOP' });

    const pseudonym = smsAnalyticsDistinctId(MESSAGE_PARAMS.From!);
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: pseudonym,
      event: 'sms_inbound_received',
      properties: {
        decision: null,
        known_sender: null,
        carrier_keyword: 'STOP',
      },
      uuid: expect.any(String),
    });
    expect(mockCapture).toHaveBeenCalledWith({
      distinctId: pseudonym,
      event: 'sms_opt_out',
      properties: { decision: null },
      uuid: expect.any(String),
    });
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it('given a HELP text, when handled, then no opt-out is captured', async () => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);

    await handle({ ...MESSAGE_PARAMS, Body: 'HELP' });

    expect(mockCapture).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: 'sms_opt_out' }),
    );
    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'sms_inbound_received',
        properties: expect.objectContaining({ carrier_keyword: 'HELP' }),
      }),
    );
  });

  it('given no HMAC secret, when an unknown sender texts, then no event is captured and the message still forwards', async () => {
    const response = await handle(MESSAGE_PARAMS);

    expect(response.status).toBe(200);
    expect(inngest.send).toHaveBeenCalled();
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('given the To number is bound to a decision, when a message arrives, then the capture names the decision', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('SMS_ANALYTICS_HMAC_SECRET', HMAC_SECRET);
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({ instanceCount: 1 });
    const instanceId = setup.instance.instance.id;
    const profile = await db.query.profiles.findFirst({
      where: { id: setup.instance.profileId },
      columns: { slug: true },
    });
    await createDecisionPhoneNumber({
      processInstanceId: instanceId,
      phoneNumber: '+16145550610',
    });

    await handle({ ...MESSAGE_PARAMS, To: '+16145550610' });

    expect(mockCapture).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'sms_inbound_received',
        properties: expect.objectContaining({ decision: profile?.slug }),
      }),
    );
  });
});
