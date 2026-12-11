// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { AdvancePhaseConfirm } from './AdvancePhaseConfirm';

const { push, refresh } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  useRouter: () => ({ push, refresh }),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      transitionFromPhase: {
        useMutation: ({ onSuccess }: { onSuccess: () => void }) => ({
          mutate: onSuccess,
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
  vi.clearAllMocks();
});

describe('AdvancePhaseConfirm', () => {
  it('takes the admin to the current phase page, where they make selections, after the advance', async () => {
    renderConfirm({ decisionSlug: 'community-fund' });

    await confirmAdvance();

    expect(push).toHaveBeenCalledWith('/decisions/community-fund/current');
    expect(refresh).toHaveBeenCalled();
  });

  it('stays on the page and refreshes it when the decision slug is not known', async () => {
    renderConfirm({});

    await confirmAdvance();

    expect(push).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });
});
