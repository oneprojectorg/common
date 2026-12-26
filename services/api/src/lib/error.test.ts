import { ConflictError, NotFoundError } from '@op/common';
import { TRPCError } from '@trpc/server';
import { describe, expect, it } from 'vitest';

import { errorFormatter } from './error';

const format = (cause: Error) =>
  errorFormatter({
    error: new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause }),
    shape: {
      code: -32603,
      message: cause.message,
      data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 },
    },
    type: 'mutation',
    path: 'organization.deleteOrganization',
    input: undefined,
    ctx: undefined,
  });

describe('errorFormatter', () => {
  it('sends the details of a conflict to the client', () => {
    const shape = format(
      new ConflictError('Refused', { soleStewardProjectCount: 2 }),
    );

    expect(shape.data).toMatchObject({
      code: 'CONFLICT',
      httpStatus: 409,
      details: { soleStewardProjectCount: 2 },
    });
  });

  it('sends no details for any other Common error', () => {
    const shape = format(new NotFoundError('Organization'));

    expect(shape.data).not.toHaveProperty('details');
  });
});
