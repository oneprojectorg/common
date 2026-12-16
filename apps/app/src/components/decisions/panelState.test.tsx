// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDecisionPanelState } from './panelState';

afterEach(cleanup);

const renderPanelState = (searchParams = '') => {
  const onUrlUpdate = vi.fn();
  const hook = renderHook(() => useDecisionPanelState(), {
    wrapper: withNuqsTestingAdapter({
      searchParams,
      hasMemory: true,
      onUrlUpdate,
    }),
  });
  const lastQuery = () => onUrlUpdate.mock.lastCall?.[0].queryString;
  return { ...hook, lastQuery };
};

describe('useDecisionPanelState', () => {
  it('opens the Resources tab on the add form', async () => {
    const { result, lastQuery } = renderPanelState();

    await act(() =>
      result.current.openPanel('resources', { addResource: true }),
    );

    expect(lastQuery()).toBe('?panel=resources&addResource=true');
    expect(result.current.isAddingResource).toBe(true);
  });

  it('clears the add form when the panel closes', async () => {
    const { result, lastQuery } = renderPanelState(
      'panel=resources&addResource=true',
    );

    await act(() => result.current.openPanel(null));

    expect(lastQuery()).toBe('');
    expect(result.current.panel).toBeNull();
    expect(result.current.isAddingResource).toBe(false);
  });

  it('clears the add form when switching to Updates', async () => {
    const { result, lastQuery } = renderPanelState(
      'panel=resources&addResource=true',
    );

    await act(() => result.current.openPanel('updates'));

    expect(lastQuery()).toBe('?panel=updates');
    expect(result.current.isAddingResource).toBe(false);
  });

  it('never sets the add form on the Updates tab', async () => {
    const { result, lastQuery } = renderPanelState();

    await act(() => result.current.openPanel('updates', { addResource: true }));

    expect(lastQuery()).toBe('?panel=updates');
  });

  it('ignores addResource in the URL outside the Resources tab', () => {
    const { result } = renderPanelState('panel=updates&addResource=true');

    expect(result.current.panel).toBe('updates');
    expect(result.current.isAddingResource).toBe(false);
  });
});
