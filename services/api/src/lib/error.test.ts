import { NoAccountError } from '@op/common';
import { TRPCError } from '@trpc/server';
import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc';
import { describe, expect, it } from 'vitest';

import { errorFormatter } from './error';

const format = (cause: Error) =>
  errorFormatter({
    error: new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause }),
    type: 'mutation',
    path: 'decision.addPhaseInvitee',
    input: undefined,
    ctx: undefined,
    shape: {
      message: cause.message,
      code: TRPC_ERROR_CODES_BY_KEY.INTERNAL_SERVER_ERROR,
      data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
  });

/** `data` is typed as a bare object, so the key is read through a guard. */
const errorCodeOf = (data: object) =>
  'errorCode' in data ? data.errorCode : undefined;

describe('errorFormatter', () => {
  it('sends the error code of a NoAccountError as data.errorCode', () => {
    const { data } = format(new NoAccountError());

    expect(errorCodeOf(data)).toBe('NO_ACCOUNT');
  });

  it('sends no error code for an ordinary error', () => {
    const { data } = format(new Error('boom'));

    expect(errorCodeOf(data)).toBeUndefined();
  });
});
