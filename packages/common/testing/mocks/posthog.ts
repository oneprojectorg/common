import { vi } from 'vitest';

export const mockGetAllFlags = vi.fn(
  async (): Promise<Record<string, string | boolean>> => ({}),
);

export const mockCapture = vi.fn();

export const mockAlias = vi.fn();

export const mockFlush = vi.fn(async (): Promise<void> => {});
