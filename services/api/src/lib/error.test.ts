import { RateLimitError } from '@op/common';
import { TRPCError } from '@trpc/server';
import { describe, expect, it } from 'vitest';

import { errorFormatter } from './error';

const formatCause = (cause: Error) =>
  errorFormatter({
    shape: {
      code: -32603,
      message: cause.message,
      data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    error: new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause }),
    type: 'query',
    path: 'account.login',
    input: undefined,
    ctx: undefined,
  });

describe('errorFormatter', () => {
  it('passes a rate limit wait on to the client', () => {
    const { data } = formatCause(
      new RateLimitError(undefined, { retryAfterSeconds: 7 }),
    );

    expect(data).toMatchObject({ httpStatus: 429, retryAfterSeconds: 7 });
  });

  it('leaves the wait out when the limit gives none', () => {
    const { data } = formatCause(new RateLimitError());

    expect(data).toMatchObject({ httpStatus: 429 });
    expect(data).toHaveProperty('retryAfterSeconds', undefined);
  });
});
