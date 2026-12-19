import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load shared env (non-secret config like feature flags, API URLs, etc.)
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });

// E2E environment — all values are deterministic local-only keys from `supabase start`.
// These override anything loaded from .env.local so that E2E always targets the
// isolated local Supabase instance (ports 56xxx).
Object.assign(process.env, {
  NODE_ENV: 'test',
  E2E: 'true',
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:56321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
  SUPABASE_SERVICE_ROLE: 'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:56322/postgres',
  REDIS_URL: 'redis://127.0.0.1:6380',
  S3_ASSET_ROOT: 'http://127.0.0.1:56321/storage/v1/object/public/assets',
  // Dummy values — the e2e mock (@op/collab/e2e) ignores these, but
  // getProposalDocumentsContent guards on their presence before calling the client.
  TIPTAP_SECRET: 'e2e',
  NEXT_PUBLIC_TIPTAP_APP_ID: 'e2e',
});

/**
 * Playwright configuration for e2e tests.
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: 'html',
  timeout: 60_000, // 60 seconds per test

  use: {
    baseURL: 'http://localhost:4100',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Honour the app's motion-reduce variants so axe never scans a colour
    // transition halfway (the wizard's step badge failed contrast that way).
    contextOptions: { reducedMotion: 'reduce' },
  },

  /**
   * Inngest dev server, for specs that exercise a background workflow.
   *
   * `apps/api` already serves the workflow handler at /api/v1/workflows; this
   * is the piece that relays a sent event back to it. Without it an export is
   * accepted and then never runs.
   *
   * Owned here rather than by a CI step on purpose: the e2e workflow triggers
   * on `pull_request_target`, so GitHub runs the workflow file from the base
   * branch. A step added on a feature branch does not execute until it has
   * merged, which would leave any PR introducing one red for a reason that has
   * nothing to do with its changes. This config is checked out from the PR, so
   * it takes effect immediately.
   *
   * Reused when one is already listening. Locally that is the only option — a
   * second dev server cannot start beside the one the `:3300` stack uses,
   * because the executor's gRPC ports are fixed — and specs sync themselves
   * into whichever server answers rather than assuming they own it.
   */
  webServer: {
    command:
      'pnpm exec inngest-cli dev --no-discovery -u http://localhost:4300/api/v1/workflows',
    cwd: path.resolve(__dirname, '../../services/workflows'),
    url: 'http://127.0.0.1:8288/health',
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },

  projects: [
    {
      name: 'e2e',
      testIgnore: '**/a11y-baseline.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // Path-based isolation of the axe-core baseline spec. CI runs `--project=e2e`
      // for the sharded e2e run and `--project=a11y` for the dedicated baseline job
      // so the spec is not double-executed.
      name: 'a11y',
      testMatch: '**/a11y-baseline.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
