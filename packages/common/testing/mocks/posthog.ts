import { vi } from 'vitest';

export const mockGetAllFlags = vi.fn(
  async (): Promise<Record<string, string | boolean>> => ({}),
);
