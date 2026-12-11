// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { AdvancePhaseConfirm } from './AdvancePhaseConfirm';

const { push, refresh, mutation } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  mutation: { fails: false },
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  useRouter: () => ({ push, refresh }),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      transitionFromPhase: {
        useMutation: ({
          onSuccess,
          onError,
        }: {
          onSuccess: () => void;
          onError: (error: Error) => void;
        }) => ({
          mutate: () =>
            mutation.fails ? onError(new Error('Advance failed')) : onSuccess(),
          isPending: false,
        }),
      },
    },
  },
}));

const renderConfirm = ({ decisionSlug }: { decisionSlug?: string }) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AdvancePhaseConfirm
        instanceId="instance-1"
        decisionSlug={decisionSlug}
        currentPhaseId="submission"
        currentPhaseName="Submission"
        nextPhaseName="Review"
        isOpen
        onClose={vi.fn()}
        onDismissWithoutAdvance={vi.fn()}
      />
    </NextIntlClientProvider>,
  );

const confirmAdvance = () =>
  userEvent.click(
    screen.getByRole('button', {
      name: messages.decisions.processBuilder.advancePhaseAction,
    }),
  );

afterEach(() => {
  cleanup();
  mutation.fails = false;
  vi.clearAllMocks();
});

describe('AdvancePhaseConfirm', () => {
  it('takes the admin to the current phase page, where they make selections, after the advance', async () => {
    renderConfirm({ decisionSlug: 'community-fund' });

    await confirmAdvance();

    expect(push).toHaveBeenCalledWith('/decisions/community-fund/current');
    expect(push.mock.invocationCallOrder[0]).toBeLessThan(
      refresh.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('stays on the page and refreshes it when the decision slug is not known', async () => {
    renderConfirm({});

    await confirmAdvance();

    expect(push).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('stays on the page when the advance fails', async () => {
    mutation.fails = true;
    renderConfirm({ decisionSlug: 'community-fund' });

    await confirmAdvance();

    expect(push).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
