// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResourceErrorBoundary } from './ResourceErrorBoundary';

vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('FORBIDDEN');
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const Throws = ({ httpStatus }: { httpStatus: number }) => {
  throw Object.assign(new Error('Request failed'), { data: { httpStatus } });
};

const renderWith = (httpStatus: number) => () =>
  render(
    <ResourceErrorBoundary>
      <Throws httpStatus={httpStatus} />
    </ResourceErrorBoundary>,
  );

describe('ResourceErrorBoundary', () => {
  afterEach(cleanup);

  // A signed-out caller on a tier-gated query gets a 401; forbidding it lets
  // the decision no-access screen send them to login instead of error.tsx.
  it.each([401, 403])('forbids a %i', (status) => {
    expect(renderWith(status)).toThrow('FORBIDDEN');
  });

  it.each([400, 404])('is not found on a %i', (status) => {
    expect(renderWith(status)).toThrow('NOT_FOUND');
  });

  it('rethrows any other status', () => {
    expect(renderWith(500)).toThrow('Request failed');
  });
});
