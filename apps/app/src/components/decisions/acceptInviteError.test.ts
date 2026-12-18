import { TRPCClientError } from '@trpc/client';
import { describe, expect, it } from 'vitest';

import { needsShownNameToAccept } from './acceptInviteError';

const clientError = (httpStatus: number) =>
  TRPCClientError.from({
    error: {
      message: 'Request failed',
      code: -32600,
      data: { httpStatus, code: 'BAD_REQUEST' },
    },
  });

describe('needsShownNameToAccept', () => {
  it('recognises the refusal an anonymous member gets for a new role', () => {
    expect(needsShownNameToAccept(clientError(412))).toBe(true);
  });

  it('leaves every other failure to the generic message', () => {
    expect(needsShownNameToAccept(clientError(409))).toBe(false);
    expect(needsShownNameToAccept(new Error('Network down'))).toBe(false);
  });
});
