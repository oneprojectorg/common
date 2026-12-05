import type { ChannelName } from '@op/common/realtime';
import { createIsolatedSession } from '@op/common/testing';
import {
  createChunks,
  stringFromBase64URL,
  stringToBase64URL,
} from '@supabase/ssr';
import type { Session } from '@supabase/supabase-js';
import { z } from 'zod';

import { appRouter } from '../routers';
import { createCallerFactory } from '../trpcFactory';
import type { TContext } from '../types';

const createCaller = createCallerFactory(appRouter);

export {
  createIsolatedSession,
  createIsolatedTestClient,
  createTestUser,
  getCurrentTestSession,
  insertTestData,
  signInTestUser,
  signOutTestUser,
  supabaseTestAdminClient,
  supabaseTestClient,
  TEST_USER_DEFAULT_PASSWORD,
} from '@op/common/testing';

const jwtExpirySchema = z.object({ exp: z.number() });

/**
 * Writes a session into the auth cookies the way `@supabase/ssr` does. A
 * `setSession` call would do the same, but it first fetches the user from
 * GoTrue, once for each test caller.
 */
export async function sessionToCookies(
  session: Session,
): Promise<Record<string, string>> {
  if (!session) {
    return {};
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set');
  }

  // The default storage key that `@supabase/supabase-js` derives from the URL.
  const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

  const [, encodedPayload = ''] = session.access_token.split('.');
  const { exp } = jwtExpirySchema.parse(
    JSON.parse(stringFromBase64URL(encodedPayload)),
  );

  // Same keys, in the same order, as `_setSession` in `@supabase/auth-js`.
  const storedSession = {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    user: session.user,
    token_type: 'bearer',
    expires_in: exp - Date.now() / 1000,
    expires_at: exp,
  };

  const chunks = createChunks(
    storageKey,
    `base64-${stringToBase64URL(JSON.stringify(storedSession))}`,
  );

  return Object.fromEntries(chunks.map(({ name, value }) => [name, value]));
}

/**
 * Creates a test context with proper cookie handling for authentication
 * This allows the server-side Supabase client to authenticate properly in tests
 */
export async function createTestContextWithSession(
  session: Session | null,
): Promise<TContext> {
  const cookies = session ? await sessionToCookies(session) : {};

  return {
    req: {
      headers: { get: () => '127.0.0.1' },
      url: 'http://localhost:3000/api/trpc',
    } as any,
    ip: '127.0.0.1',
    reqUrl: 'http://localhost:3000/api/trpc',
    requestId: 'test-request-id',
    getCookies: () => cookies,
    getCookie: (name: string) => cookies[name],
    setCookie: ({ name, value }: { name: string; value: string }) => {
      cookies[name] = value;
    },
    registerMutationChannels: () => {},
    registerQueryChannels: () => {},
    time: Date.now(),
    isServerSideCall: true,
  };
}

/**
 * Creates a tRPC caller authenticated as the given user.
 */
export async function createAuthenticatedCaller(email: string) {
  return createCallerWithContext({ email });
}

export async function createChannelRecordingCaller(email: string) {
  const mutationChannels: ChannelName[] = [];
  const caller = await createCallerWithContext({
    email,
    overrides: {
      registerMutationChannels: (channels) => {
        mutationChannels.push(...channels);
      },
    },
  });

  return { caller, mutationChannels };
}

async function createCallerWithContext({
  email,
  overrides = {},
}: {
  email: string;
  overrides?: Partial<TContext>;
}) {
  const { session } = await createIsolatedSession(email);
  return createCaller({
    ...(await createTestContextWithSession(session)),
    ...overrides,
  });
}
