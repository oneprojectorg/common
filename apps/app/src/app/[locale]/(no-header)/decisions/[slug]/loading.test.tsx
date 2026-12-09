// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import Loading from './loading';

const { getHasProcessPage } = vi.hoisted(() => ({
  getHasProcessPage: vi.fn<() => Promise<boolean>>(),
}));

vi.mock('./(decision-view)/getHasProcessPage', () => ({ getHasProcessPage }));
vi.mock(
  '@/components/decisions/ProcessAdmin/ProcessAdminOverviewSkeleton',
  () => ({
    ProcessAdminOverviewSkeleton: () => <div data-testid="process-skeleton" />,
  }),
);
vi.mock('@/components/skeletons/DecisionSkeleton', () => ({
  DecisionHeaderBarSkeleton: () => <div data-testid="old-header-skeleton" />,
  DecisionContentSkeleton: () => <div data-testid="old-content-skeleton" />,
}));

const renderLoading = async () => render(await Loading());

describe('the decision page loading state', () => {
  afterEach(cleanup);

  it('shows the process page skeleton to a viewer who gets the process page', async () => {
    getHasProcessPage.mockResolvedValue(true);
    await renderLoading();

    expect(screen.getByTestId('process-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('old-header-skeleton')).toBeNull();
  });

  it('keeps the old header and overview skeleton for everyone else', async () => {
    getHasProcessPage.mockResolvedValue(false);
    await renderLoading();

    expect(screen.getByTestId('old-header-skeleton')).toBeTruthy();
    expect(screen.getByTestId('old-content-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('process-skeleton')).toBeNull();
  });
});
