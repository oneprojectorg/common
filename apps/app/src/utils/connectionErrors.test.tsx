// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useConnectionStatus } from './connectionErrors';

const ConnectionStatusText = () => String(useConnectionStatus());

describe('useConnectionStatus', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders online before it reads the browser, so the server and the first client render agree', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    expect(renderToString(createElement(ConnectionStatusText))).toBe('true');
  });

  it('reads the browser status after the first render', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    const { result } = renderHook(() => useConnectionStatus());

    expect(result.current).toBe(false);
  });

  it('follows the offline and online events', () => {
    const { result } = renderHook(() => useConnectionStatus());
    expect(result.current).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });
});
