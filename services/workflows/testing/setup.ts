import { pointFlushAtTestHocuspocus } from '@op/common/testing/hocuspocus';
import { vi } from 'vitest';

pointFlushAtTestHocuspocus();

vi.mock('@op/analytics/client', async () => {
  const { mockAlias, mockCapture, mockFlush, mockGetAllFlags } =
    await import('@op/common/testing/mocks/posthog');
  return {
    default: () => ({
      capture: mockCapture,
      alias: mockAlias,
      flush: mockFlush,
      identify() {},
      getAllFlags: mockGetAllFlags,
      async shutdown() {},
    }),
  };
});
vi.mock('@op/common/src/services/notification/provider', async () =>
  (await import('./mocks/sms')).smsProviderMock(),
);
vi.mock('@op/common/src/services/decision/geocoder', async () =>
  (await import('./mocks/geocoder')).geocoderMock(),
);
vi.mock(
  'deepl-node',
  async () => (await import('@op/common/testing/mocks/deepl')).deeplMock,
);
// The shared setup's `vi.mock('@op/events')` strips `inngest.createFunction`.
vi.mock('../../../packages/common/testing/setup', async () => {
  const { createSBServiceClient } = await import('@op/supabase/server');
  return {
    supabaseTestClient: createSBServiceClient(),
    supabaseTestAdminClient: createSBServiceClient(),
  };
});
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({
  NextRequest: class {},
  NextResponse: class {},
  cookies: () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));
