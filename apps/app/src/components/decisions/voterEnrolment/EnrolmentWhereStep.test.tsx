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

const { affirm, choose, chooseHandle, invalidate, resolve, rule, suggest } =
  vi.hoisted(() => {
    const chooseHandle: { finish: () => void } = { finish: () => undefined };

    return {
      rule: {
        attestation: 'I live in the city',
        boundary: false,
        chooseCategory: true,
      },
      affirm: vi.fn(async () => ({ enrolledAt: '2026-12-01T00:00:00.000Z' })),
      choose: vi.fn(
        () =>
          new Promise<{ taxonomyTermId: string }>((done) => {
            chooseHandle.finish = () => done({ taxonomyTermId: 'north' });
          }),
      ),
      chooseHandle,
      invalidate: vi.fn(async () => undefined),
      resolve: vi.fn(async () => ({
        status: 'resolved',
        boundary: { id: 'b1', name: 'North side' },
      })),
      suggest: vi.fn(async () => ({
        items: [
          {
            id: 'place-1',
            name: 'Columbus City Hall',
            address: '90 W Broad St, Columbus, OH',
          },
        ],
      })),
    };
  });

vi.mock('@op/api/client', () => {
  // Distinct keys, as the real client's, for `useIsMutating`.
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
              rule,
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
        client: {
          decision: { suggestVoterAddresses: { mutate: suggest } },
        },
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
    rule.boundary = false;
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

  it('given a typed address, when the voter picks a suggestion, then that address is looked up and its term shows', async () => {
    rule.boundary = true;
    const user = userEvent.setup();
    renderStep();

    await user.type(
      screen.getByRole('combobox', { name: 'Home address' }),
      '90 W Broad',
    );
    await user.click(
      await screen.findByRole('option', { name: /Columbus City Hall/ }),
    );

    expect(
      await screen.findByText("You'll be shown proposals in", { exact: false }),
    ).toBeTruthy();
    expect(suggest).toHaveBeenCalledWith({
      processInstanceId: 'instance-1',
      query: '90 W Broad',
    });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith({
      processInstanceId: 'instance-1',
      address: '90 W Broad St, Columbus, OH',
    });
  });

  it('given suggestions that fail while the voter types, then the field shows no results and no error', async () => {
    rule.boundary = true;
    suggest.mockRejectedValueOnce(new Error('Maps API error'));
    const user = userEvent.setup();
    renderStep();

    await user.type(
      screen.getByRole('combobox', { name: 'Home address' }),
      'col',
    );

    expect(await screen.findByText('No results')).toBeTruthy();
    expect(suggest).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/couldn't look up/)).toBeNull();
  });

  it('given suggestions for a typed address, when the voter clears the field, then none stay pickable', async () => {
    rule.boundary = true;
    const user = userEvent.setup();
    renderStep();
    const field = screen.getByRole('combobox', { name: 'Home address' });

    await user.type(field, '90 W Broad');
    expect(
      await screen.findByRole('option', { name: /Columbus City Hall/ }),
    ).toBeTruthy();

    await user.clear(field);

    await waitFor(() => expect(screen.queryByRole('option')).toBeNull());
    expect(resolve).not.toHaveBeenCalled();
  });
});
