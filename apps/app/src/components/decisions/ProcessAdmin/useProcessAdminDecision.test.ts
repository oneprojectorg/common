// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useProcessAdminDecision } from './useProcessAdminDecision';

const { useSuspenseQuery } = vi.hoisted(() => ({
  useSuspenseQuery: vi.fn(() => [{ name: 'Community Fund' }]),
}));

vi.mock('@op/api/client', () => ({
  trpc: { decision: { getDecisionBySlug: { useSuspenseQuery } } },
}));

describe('useProcessAdminDecision', () => {
  it('refetches on every mount so the page subscribes to the decision channel', () => {
    renderHook(() => useProcessAdminDecision('community-fund'));

    expect(useSuspenseQuery).toHaveBeenCalledWith(
      { slug: 'community-fund' },
      { refetchOnMount: 'always' },
    );
  });
});
