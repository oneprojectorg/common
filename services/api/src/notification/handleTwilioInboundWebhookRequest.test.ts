import {
  SMS_BALLOT_NEEDS_DECISION_MESSAGE,
  parsePhoneNumber,
} from '@op/common';
import { TestPhoneAuthDataManager } from '@op/common/testing/helpers';
// The ack-sending cases force flags on through NEXT_PUBLIC_E2E rather than
// this spy; that path never reaches the flag cache, so no test can serve
// another test a cached answer.
import { mockIncrementWithStatus } from '@op/common/testing/mocks/cache';
import { mockGetAllFlags } from '@op/common/testing/mocks/posthog';
import {
  SMS_RATE_LIMIT_PER_NUMBER,
  SMS_RATE_LIMIT_WINDOW_SECONDS,
} from '@op/core/sms';
import { Events, inngest } from '@op/events';
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleTwilioInboundWebhookRequest } from './handleTwilioInboundWebhookRequest';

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

  it.sequential('given the sms-commands flag is off, when a confirmed number texts a command, then the reply stays empty', async ({
    task,
    onTestFinished,
  }) => {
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
  });

  it.sequential('given the flag lookup fails, when a confirmed number texts a command, then no ack promises a reply', async ({
    task,
    onTestFinished,
  }) => {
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
  });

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

  it('given LIST from a confirmed number with no ballot, when handled, then the webhook returns the needs-decision reply itself', async ({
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

    expect(response.status).toBe(200);
    expect(response.body).toBe(
      `<Response><Message>${SMS_BALLOT_NEEDS_DECISION_MESSAGE}</Message></Response>`,
    );
    expect(inngest.send).not.toHaveBeenCalled();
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
    const params = { ...MESSAGE_PARAMS, From: phone, Body: 'LIST' };
    const signature = signTwilioRequest(AUTH_TOKEN, URL, params);

    const response = await handleTwilioInboundWebhookRequest({
      rawBody: rawBodyOf(params),
      signature,
      url: URL,
    });

    expect(response.status).toBe(200);
    expect(response.body).toBe(
      `<Response><Message>${SMS_BALLOT_NEEDS_DECISION_MESSAGE}</Message></Response>`,
    );
    expect(inngest.send).not.toHaveBeenCalled();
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
