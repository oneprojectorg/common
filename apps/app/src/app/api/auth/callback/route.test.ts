import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GET } from './route';

const { getUser, exchangeCodeForSession, signOut, login } = vi.hoisted(() => ({
  getUser: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  login: vi.fn(async () => true),
}));

vi.mock('@op/supabase/server', () => ({
  createSBServerClient: async () => ({
    auth: { getUser, exchangeCodeForSession, signOut },
  }),
}));
vi.mock('@op/api/serverClient', () => ({
  createClient: async () => ({ account: { login } }),
}));
vi.mock('@op/core', () => ({
  OPURLConfig: () => ({ ENV_URL: 'https://app.test' }),
}));
vi.mock('@op/logging', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const ONBOARDING = '/en/start?promote=1&redirect=%2Fen%2Fdecisions%2Fpb';

const callback = (params: Record<string, string>) =>
  GET(
    new NextRequest(
      `https://app.test/api/auth/callback?${new URLSearchParams(params)}`,
    ),
  );

const signedInAs = (id: string) => ({
  data: { user: { id, email: 'voter@example.com' }, session: {} },
  error: null,
});

describe('/api/auth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('given Google was linked onto the visitor session, then the allow-list is not consulted and they go on to onboarding', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'anon-1' } } });
    exchangeCodeForSession.mockResolvedValue(signedInAs('anon-1'));

    const response = await callback({
      code: 'c',
      link: '1',
      redirect: ONBOARDING,
    });

    expect(login).not.toHaveBeenCalled();
    expect(response.headers.get('location')).toBe(
      `https://app.test${ONBOARDING}`,
    );
  });

  it('given a link callback that returns a different user, then the allow-list still gates it', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'anon-1' } } });
    exchangeCodeForSession.mockResolvedValue(signedInAs('fresh-2'));
    login.mockRejectedValueOnce(new Error('invite-only'));

    const response = await callback({
      code: 'c',
      link: '1',
      redirect: ONBOARDING,
    });

    expect(login).toHaveBeenCalledWith({
      email: 'voter@example.com',
      usingOAuth: true,
    });
    expect(signOut).toHaveBeenCalled();
    expect(response.headers.get('location')).toMatch(/\/login\?error=/);
  });

  it('given a sign-in without link, then the session is not read before the exchange and the allow-list gates it', async () => {
    exchangeCodeForSession.mockResolvedValue(signedInAs('anon-1'));

    await callback({ code: 'c', redirect: ONBOARDING });

    expect(getUser).not.toHaveBeenCalled();
    expect(login).toHaveBeenCalled();
  });

  it('given the Google account already has an account, then they are sent to log in and brought back afterwards', async () => {
    const response = await callback({
      link: '1',
      redirect: ONBOARDING,
      error: 'invalid_request',
      error_code: 'identity_already_exists',
    });

    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('error')).toBe('account_exists');
    expect(location.searchParams.get('redirect')).toBe(ONBOARDING);
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('given a link that fails for another reason, then login gets a code it can translate, not English text', async () => {
    const response = await callback({
      link: '1',
      redirect: ONBOARDING,
      error: 'access_denied',
    });

    const location = new URL(response.headers.get('location') ?? '');
    expect(location.searchParams.get('error')).toBe('link_failed');
    expect(location.searchParams.get('redirect')).toBe(ONBOARDING);
  });
});
