// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import LoginPage from './page';

const { authUser } = vi.hoisted(() => ({
  authUser: {
    current: {
      data: { user: null, error: null },
      isPending: false,
      isFetching: false,
      isFetchedAfterMount: false,
    },
  },
}));

vi.mock('@op/hooks', () => ({
  useAuthUser: () => authUser.current,
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/LoginPanel', () => ({
  LoginPanel: () => <div data-testid="login-panel" />,
}));

vi.mock('@/components/LinkAccountPanel', () => ({
  LinkAccountPanel: () => <div data-testid="link-account-panel" />,
}));

afterEach(cleanup);

describe('LoginPage', () => {
  it('waits for its own session check before trusting persisted data', () => {
    authUser.current = {
      data: { user: null, error: null },
      isPending: false,
      isFetching: true,
      isFetchedAfterMount: false,
    };

    render(<LoginPage />);

    expect(screen.queryByTestId('login-panel')).toBeNull();
  });

  it('keeps the panel mounted while the session refetches on window focus', () => {
    authUser.current = {
      data: { user: null, error: null },
      isPending: false,
      isFetching: true,
      isFetchedAfterMount: true,
    };

    render(<LoginPage />);

    expect(screen.getByTestId('login-panel')).toBeTruthy();
  });
});
