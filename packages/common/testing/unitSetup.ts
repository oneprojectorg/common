import { configureFastCheck } from '@op/vitest-config/fast-check';
import { vi } from 'vitest';

configureFastCheck();

// The unit project shares one worker across files (`isolate: false`). Without
// this reset, a module that an earlier file loaded keeps that file's mocks, and
// the `vi.mock` calls of the next file do not reach it.
vi.resetModules();

const UNIT_DATABASE_GUARD_MESSAGE =
  'Unit tests must not open a database connection. Remove the .unit marker so this file runs in the integration project, or mock the @op/db entry in the test.';

// Unit tests hold no phase rows, so readers fall back to instanceData.phases.
vi.mock('../src/services/decision/phaseHelpers', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../src/services/decision/phaseHelpers')
  >()),
  listPhasesByInstance: vi.fn(async () => new Map()),
}));

// The real client reads `collaboration_documents` and signs with a server-only
// secret; unit tests get the in-memory mock the integration project uses.
vi.mock('@op/collab', async () => import('@op/collab/testing'));

// Each factory throws on import, so a unit test that pulls in the real client
// through any entry of @op/db fails instead of quietly opening a connection to
// the test database.
vi.mock('@op/db', () => {
  throw new Error(UNIT_DATABASE_GUARD_MESSAGE);
});
vi.mock('@op/db/client', () => {
  throw new Error(UNIT_DATABASE_GUARD_MESSAGE);
});
vi.mock('@op/db/test', () => {
  throw new Error(UNIT_DATABASE_GUARD_MESSAGE);
});
