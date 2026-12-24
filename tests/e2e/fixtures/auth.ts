import {
  type CreateOrganizationResult,
  TEST_USER_DEFAULT_PASSWORD,
  createOrganization,
} from '@op/common/testing/data';
import { activities, notifications } from '@op/db/schema';
import { db } from '@op/db/test';
import type { Page } from '@playwright/test';
import { test as base } from '@playwright/test';
import {
  type Session,
  type SupabaseClient,
  createClient,
} from '@supabase/supabase-js';

export { TEST_USER_DEFAULT_PASSWORD };

interface AuthenticatedUser {
  email: string;
  password: string;
  authUserId: string;
}

interface StorageState {
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'Lax' | 'Strict' | 'None';
  }>;
  origins: Array<{
    origin: string;
    localStorage: Array<{ name: string; value: string }>;
  }>;
}

interface WorkerFixtures {
  workerStorageState: StorageState;
  workerAuthUser: AuthenticatedUser;
  workerOrg: CreateOrganizationResult;
  supabaseAdmin: SupabaseClient;
}

interface TestFixtures {
  authenticatedPage: Page;
  authenticatedUser: AuthenticatedUser;
  org: CreateOrganizationResult;
}

/** posthog-js keeps an explicit opt-in/out answer under this key. */
export const ANALYTICS_CONSENT_KEY_PREFIX = '__ph_opt_in_out_';

/**
 * The local-storage entry posthog-js writes when a visitor rejects tracking.
 * Empty when no PostHog key is configured — the app doesn't raise the consent
 * prompt without one, so there is nothing to answer.
 */
function analyticsConsentAnswered(): Array<{ name: string; value: string }> {
  const token = process.env.NEXT_PUBLIC_POSTHOG_KEY;

  return token
    ? [{ name: `${ANALYTICS_CONSENT_KEY_PREFIX}${token}`, value: '0' }]
    : [];
}

export function createSupabaseAdminClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      'Missing required environment variables: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE',
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getSupabaseProjectId(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set');
  }

  const parsed = new URL(url);

  if (
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname.startsWith('127.') ||
    parsed.hostname === 'localhost' ||
    parsed.hostname.endsWith('.local')
  ) {
    const segment = parsed.hostname.split('.')[0];
    if (!segment) {
      throw new Error(`Could not extract project ID from URL: ${url}`);
    }
    return segment;
  }

  const match = parsed.hostname.match(/^([^.]+)\.supabase\.co$/);
  if (!match?.[1]) {
    throw new Error(`Could not extract project ID from URL: ${url}`);
  }
  return match[1];
}

// The same rows as `markProcessAnnouncementSeen` in `@op/common`, which only a
// server can import.
async function markProcessAnnouncementSeen(authUserId: string) {
  const idempotencyKey = '5c0f6a0e-8f0b-4a53-9d2e-2b7f7c1c6a41';

  await db
    .insert(activities)
    .values({
      idempotencyKey,
      verb: 'processCreation/announced',
      objectType: 'announcement',
      snapshot: { announcement: 'processCreation' },
    })
    .onConflictDoNothing({ target: activities.idempotencyKey });

  const activity = await db.query.activities.findFirst({
    where: { idempotencyKey },
    columns: { id: true },
  });

  if (!activity) {
    throw new Error('Process announcement activity is missing');
  }

  const now = new Date().toISOString();

  await db
    .insert(notifications)
    .values({
      activityId: activity.id,
      authUserId,
      category: 'processUpdates',
      seenAt: now,
      readAt: now,
    })
    .onConflictDoNothing();
}

async function signInViaApi(user: {
  email: string;
  password: string;
}): Promise<Session> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY',
    );
  }

  const response = await fetch(
    `${supabaseUrl}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
      },
      body: JSON.stringify({
        email: user.email,
        password: user.password,
      }),
    },
  );

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Failed to sign in via API: ${response.status} - ${errorBody}`,
    );
  }

  const session = (await response.json()) as Session;

  // E2E forces every flag on, so without this the announcement opens over each
  // spec's first page.
  await markProcessAnnouncementSeen(session.user.id);

  return session;
}

/**
 * Build Supabase session cookies for a given session.
 * Mirrors the chunked base64 cookie format that @supabase/ssr expects.
 */
function buildSessionCookies(session: Session) {
  const storageKey = `sb-${getSupabaseProjectId()}-auth-token`;
  const sessionJson = JSON.stringify(session);
  const base64Encoded = Buffer.from(sessionJson)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const base64Value = `base64-${base64Encoded}`;

  const CHUNK_SIZE = 3180;
  const chunks: string[] = [];
  for (let i = 0; i < base64Value.length; i += CHUNK_SIZE) {
    chunks.push(base64Value.slice(i, i + CHUNK_SIZE));
  }

  const cookies = chunks.map((chunk, i) => ({
    name: chunks.length === 1 ? storageKey : `${storageKey}.${i}`,
    value: chunk,
    domain: 'localhost',
    path: '/',
    expires: -1,
    httpOnly: false,
    secure: false,
    sameSite: 'Lax' as const,
  }));

  return { cookies, storageKey, sessionJson };
}

async function signInAnonymouslyViaApi(): Promise<Session> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY',
    );
  }

  const response = await fetch(`${supabaseUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
    },
    body: JSON.stringify({ data: {}, gotrue_meta_security: {} }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Failed to sign in anonymously: ${response.status} - ${errorBody}`,
    );
  }

  return (await response.json()) as Session;
}

/**
 * Apply a session to a Playwright page via cookies + localStorage so the app
 * treats the browser as authenticated.
 */
async function applySession(page: Page, session: Session) {
  const { cookies, storageKey, sessionJson } = buildSessionCookies(session);

  await page.context().addCookies(cookies);

  // Inject localStorage via an init script that runs before any page JS.
  // This avoids SecurityError on about:blank in CI and ensures the value
  // is available when the app's Supabase client initialises.
  await page.context().addInitScript(
    ({ key, value }) => {
      localStorage.setItem(key, value);
    },
    { key: storageKey, value: sessionJson },
  );
}

/**
 * Authenticate a Playwright page as a given user.
 * Signs in via Supabase REST API, then sets session cookies and localStorage
 * so the app treats the browser as authenticated.
 */
export async function authenticateAsUser(
  page: Page,
  user: { email: string; password: string },
) {
  const session = await signInViaApi(user);
  await applySession(page, session);
}

/**
 * Establish an anonymous Supabase session on the page (Supabase anonymous
 * sign-in). The app treats this as a signed-in-but-not-a-member visitor.
 */
export async function authenticateAnonymously(page: Page) {
  const session = await signInAnonymouslyViaApi();
  await applySession(page, session);
}

/**
 * A visitor with no session, and the analytics consent prompt answered (see
 * createSignedInStorageState) so it does not sit over the page.
 */
export function anonymousStorageState(): StorageState {
  return {
    cookies: [],
    origins: [
      {
        origin: 'http://localhost:4100',
        localStorage: analyticsConsentAnswered(),
      },
    ],
  };
}

/**
 * Sign the user in through a new Supabase session and return a storage state
 * that carries it. Each call makes a session of its own.
 */
export async function createSignedInStorageState(user: {
  email: string;
  password: string;
}): Promise<StorageState> {
  const session = await signInViaApi(user);
  const { cookies, storageKey, sessionJson } = buildSessionCookies(session);

  return {
    cookies,
    origins: [
      {
        origin: 'http://localhost:4100',
        localStorage: [
          {
            name: storageKey,
            value: sessionJson,
          },
          // Answer the analytics consent prompt so it isn't sitting over
          // the corner of every page in every other spec. Specs about the
          // prompt itself clear this back out — see analytics-consent.spec.
          ...analyticsConsentAnswered(),
        ],
      },
    ],
  };
}

/**
 * Extended test fixture with authenticated browser state.
 * Each worker gets a unique test account, authenticates once via API,
 * and saves session cookies to storageState for all tests to reuse.
 */
export const test = base.extend<TestFixtures, WorkerFixtures>({
  supabaseAdmin: [
    async ({}, use) => {
      const client = createSupabaseAdminClient();
      await use(client);
    },
    { scope: 'worker' },
  ],

  workerOrg: [
    async ({ supabaseAdmin }, use, workerInfo) => {
      const testId = `w${workerInfo.workerIndex}`;
      const result = await createOrganization({
        testId,
        supabaseAdmin,
        users: { admin: 1, member: 0 },
      });

      await use(result);
    },
    { scope: 'worker' },
  ],

  workerAuthUser: [
    async ({ workerOrg }, use) => {
      await use({
        email: workerOrg.adminUser.email,
        password: TEST_USER_DEFAULT_PASSWORD,
        authUserId: workerOrg.adminUser.authUserId,
      });
    },
    { scope: 'worker' },
  ],

  workerStorageState: [
    async ({ workerAuthUser }, use) => {
      await use(await createSignedInStorageState(workerAuthUser));
    },
    { scope: 'worker' },
  ],

  storageState: async ({ workerStorageState }, use) => {
    await use(workerStorageState);
  },

  authenticatedUser: async ({ workerAuthUser }, use) => {
    await use(workerAuthUser);
  },

  org: async ({ workerOrg }, use) => {
    await use(workerOrg);
  },

  authenticatedPage: async ({ page }, use) => {
    await use(page);
  },
});

export { expect } from '@playwright/test';
