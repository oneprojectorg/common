import { beforeEach, describe, expect, it, vi } from 'vitest';

const { CommonError } = vi.hoisted(() => ({
  CommonError: class CommonError extends Error {
    statusCode: number;

    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

const refuseDecisionViewer = vi.hoisted(() => vi.fn());

vi.mock('@op/common', () => ({ CommonError }));
vi.mock('./refuseDecisionViewer', () => ({ refuseDecisionViewer }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const { interruptForDecisionError } =
  await import('./interruptForDecisionError');

const fromApi = (statusCode: number) =>
  Object.assign(new Error('Request failed'), {
    cause: new CommonError('refused', statusCode),
  });

beforeEach(() => {
  refuseDecisionViewer.mockReset();
  refuseDecisionViewer.mockRejectedValue(new Error('REFUSED'));
});

describe('interruptForDecisionError', () => {
  it.each([401, 403])('refuses the viewer on a %i', async (status) => {
    await expect(interruptForDecisionError(fromApi(status))).rejects.toThrow(
      'REFUSED',
    );
  });

  it.each([400, 404])('is not found on a %i', async (status) => {
    await expect(interruptForDecisionError(fromApi(status))).rejects.toThrow(
      'NOT_FOUND',
    );
    expect(refuseDecisionViewer).not.toHaveBeenCalled();
  });

  it('reads a CommonError thrown locally, not only one on cause', async () => {
    await expect(
      interruptForDecisionError(new CommonError('refused', 403)),
    ).rejects.toThrow('REFUSED');
  });

  it.each([
    ['a 500', fromApi(500)],
    ['a plain error', new Error('connection reset')],
    ['a non-error value', 'boom'],
  ])('returns on %s so the caller rethrows', async (_, error) => {
    await expect(interruptForDecisionError(error)).resolves.toBeUndefined();
    expect(refuseDecisionViewer).not.toHaveBeenCalled();
  });
});
