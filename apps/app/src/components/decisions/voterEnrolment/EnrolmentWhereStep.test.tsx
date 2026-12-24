import { Dialog, DialogContent } from '@op/sense/Dialog';
// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
} from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { EnrolmentWhereStep } from './EnrolmentWhereStep';

const { affirm, choose, chooseHandle, invalidate, resolve } = vi.hoisted(() => {
  // The category write stays in flight until the test lets it finish.
  const chooseHandle: { finish: () => void } = { finish: () => undefined };

  return {
    affirm: vi.fn(async () => ({ enrolledAt: '2026-12-01T00:00:00.000Z' })),
    choose: vi.fn(
      () =>
        new Promise<{ taxonomyTermId: string }>((done) => {
          chooseHandle.finish = () => done({ taxonomyTermId: 'north' });
        }),
    ),
    chooseHandle,
    invalidate: vi.fn(async () => undefined),
    resolve: vi.fn(async () => ({ status: 'resolved', boundary: null })),
  };
});

vi.mock('@op/api/client', () => {
  // Each mocked procedure carries its own key, as the real client's do.
  const procedure = <T,>(mutationFn: () => Promise<T>, key: string) => ({
    mutationKey: [[key]],
    useMutation: (options: object) =>
      useMutation({ mutationKey: [[key]], mutationFn, ...options }),
  });

  return {
    getMutationKey: ({ mutationKey }: { mutationKey: unknown[] }) =>
      mutationKey,
    trpc: {
      decision: {
        getVoterEnrolment: {
          useSuspenseQuery: () => [
            {
              rule: {
                attestation: 'I live in the city',
                boundary: false,
                chooseCategory: true,
              },
              enrolment: {
                step: 'awaiting_attestation',
                taxonomyTermId: null,
                termLabel: null,
                enrolledAt: null,
              },
            },
          ],
        },
        getCategories: {
          useSuspenseQuery: () => [
            { items: [{ id: 'north', name: 'North side' }] },
          ],
        },
        chooseVoterCategory: procedure(choose, 'chooseVoterCategory'),
        resolveVoterAddress: procedure(resolve, 'resolveVoterAddress'),
        affirmVoterAttestation: procedure(affirm, 'affirmVoterAttestation'),
      },
      useUtils: () => ({
        decision: { getVoterEnrolment: { invalidate } },
      }),
    },
  };
});

const renderStep = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <Dialog open>
          <DialogContent showCloseButton={false}>
            <EnrolmentWhereStep
              instanceId="instance-1"
              onStepViewed={() => undefined}
              onRegistered={() => undefined}
            />
          </DialogContent>
        </Dialog>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

describe('EnrolmentWhereStep', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('given an optional category still saving, when the voter has attested, then Finish waits for the save', async () => {
    const user = userEvent.setup();
    renderStep();

    await user.click(screen.getByRole('checkbox'));
    const finish = screen.getByRole('button', { name: 'Finish registering' });
    expect(finish).toHaveProperty('disabled', false);

    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'North side' }));
    expect(choose).toHaveBeenCalledTimes(1);
    expect(finish).toHaveProperty('disabled', true);

    chooseHandle.finish();
    await waitFor(() => expect(finish).toHaveProperty('disabled', false));
    expect(invalidate).toHaveBeenCalled();

    await user.click(finish);
    expect(affirm).toHaveBeenCalledTimes(1);
  });
});
