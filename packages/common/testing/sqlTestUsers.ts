import { vi } from 'vitest';

// `packages/common` integration tests call services directly and never sign
// in, so the data managers make their users with SQL and skip the bcrypt hash
// of a GoTrue sign-up. `@op/api` does not load this file: its tests sign in.
vi.mock('./supabase', async (importOriginal) => {
  const { createSqlTestUser } = await import('./createSqlTestUser');
  // A spread would copy `supabaseTestAdminClient` before `setup.ts` sets it.
  // The prototype keeps the live exports.
  return Object.create(await importOriginal(), {
    createTestUser: { value: createSqlTestUser, enumerable: true },
  });
});
