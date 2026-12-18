import { renderHook, waitFor } from '@testing-library/react';
// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { JoinFlowProvider } from '@/components/decisions/JoinFlowContext';
import { PENDING_ENGAGEMENT_PARAM } from '@/components/decisions/pendingEngagement';

import { useProposalEngagement } from './useProposalEngagement';

const { push, fetchInstance } = vi.hoisted(() => ({
  push: vi.fn(),
  fetchInstance: vi.fn(),
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push }),
  usePathname: () => '/en/decisions/a-decision',
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ decision: { getInstance: { fetch: fetchInstance } } }),
    decision: {
      getInstance: { useQuery: () => ({ data: undefined }) },
    },
  },
}));

vi.mock('@/utils/UserProvider', () => ({ useUser: () => ({ user: null }) }));
vi.mock('@/utils/isJoinEligible', () => ({ isJoinEligible: () => true }));
vi.mock('@/utils/userCanInteract', () => ({ userCanInteract: () => false }));
vi.mock('@/hooks/useRelationshipMutations', () => ({
  useRelationshipMutations: () => ({
    isLiked: false,
    isFollowed: false,
    stateUnknown: true,
    handleLike: vi.fn(),
    handleFollow: vi.fn(),
  }),
}));

const joinFlow = ({ children }: { children: ReactNode }) =>
  createElement(JoinFlowProvider, { available: true, children });

const proposal = {
  profileId: 'proposal-profile',
  processInstanceId: 'instance-1',
  submittedBy: undefined,
};

describe('useProposalEngagement for a visitor who must join first', () => {
  it('keeps the pending like when the phase has not loaded at click time', async () => {
    fetchInstance.mockResolvedValue({ currentStateId: 'phase-1' });
    const { result } = renderHook(
      () =>
        useProposalEngagement({
          proposal,
          canEngage: true,
        }),
      { wrapper: joinFlow },
    );

    result.current?.onLike();

    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    const pushed = new URL(push.mock.calls[0]?.[0], 'https://example.org');
    expect(pushed.searchParams.get('join')).toBe('like');
    expect(pushed.searchParams.get(PENDING_ENGAGEMENT_PARAM)).toBeTruthy();
  });

  it('offers no join-to-engage control on a page that cannot open the join flow', () => {
    const { result } = renderHook(() =>
      useProposalEngagement({ proposal, canEngage: true }),
    );

    expect(result.current).toBeUndefined();
  });
});
