// @vitest-environment jsdom
import { STARTED_PHASES_LOCKED } from '@op/common/client';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PhaseDeleteSection } from './PhaseDeleteSection';
import type { PhaseDeleteBlock } from './adminPhaseKind';

interface MutateCallbacks {
  onSuccess: () => void;
  onError: () => void;
}

interface DeleteHook {
  onSuccess?: () => Promise<void>;
  onError?: (error: Error) => void;
}

const { mutation, toast, logger, navigation } = vi.hoisted(() => {
  const mutation: {
    hook: DeleteHook;
    calls: { input: unknown; callbacks: MutateCallbacks }[];
    invalidate: () => Promise<void>;
  } = { hook: {}, calls: [], invalidate: vi.fn() };

  return {
    mutation,
    toast: { success: vi.fn(), error: vi.fn() },
    logger: { error: vi.fn() },
    navigation: { replace: vi.fn() },
  };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { getDecisionBySlug: { invalidate: mutation.invalidate } },
    }),
    decision: {
      deletePhase: {
        useMutation: (hook: DeleteHook) => {
          mutation.hook = hook;
          return {
            isPending: false,
            mutate: (input: unknown, callbacks: MutateCallbacks) =>
              mutation.calls.push({ input, callbacks }),
          };
        },
      },
    },
  },
}));
vi.mock('@op/sense/Toast', () => ({ toast }));
vi.mock('@op/logging/client', () => ({ logger }));
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => ({ replace: navigation.replace }),
  usePathname: () => '/',
}));

const onDeleted = vi.fn();

const renderSection = ({
  block = null,
  phaseName = 'Vote',
}: { block?: PhaseDeleteBlock | null; phaseName?: string } = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PhaseDeleteSection
        slug="community-fund"
        phaseRowId="row-vote"
        phaseName={phaseName}
        block={block}
        disabled={false}
        onDeleted={onDeleted}
      />
    </NextIntlClientProvider>,
  );

const openDialog = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Delete this phase' }));

const lastCall = () => {
  const call = mutation.calls.at(-1);
  if (!call) {
    throw new Error('No delete was sent');
  }
  return call;
};

afterEach(() => {
  cleanup();
  mutation.calls = [];
  vi.clearAllMocks();
});

describe('PhaseDeleteSection', () => {
  it('asks before deleting, naming the phase', () => {
    renderSection();
    openDialog();

    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Delete “Vote”?');
    expect(dialog.textContent).toContain(
      'The phase and everything in it will be permanently deleted.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mutation.calls).toHaveLength(0);
  });

  it('asks about an unnamed phase without quoting an empty name', () => {
    renderSection({ phaseName: '' });
    openDialog();

    expect(screen.getByRole('alertdialog').textContent).toContain(
      'Delete this phase?',
    );
  });

  it('deletes the phase, drops its draft and returns to the overview', async () => {
    renderSection();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Delete phase' }));

    expect(lastCall().input).toEqual({ phaseId: 'row-vote' });
    expect(navigation.replace).not.toHaveBeenCalled();

    await act(async () => {
      await mutation.hook.onSuccess?.();
      lastCall().callbacks.onSuccess();
    });

    expect(toast.success).toHaveBeenCalledWith('Phase deleted.');
    expect(mutation.invalidate).toHaveBeenCalledWith(
      { slug: 'community-fund' },
      undefined,
      { cancelRefetch: false },
    );
    expect(onDeleted).toHaveBeenCalledOnce();
    expect(navigation.replace).toHaveBeenCalledWith(
      expect.stringContaining('/decisions/community-fund/manage'),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each<[string, string, string]>([
    [
      'the process has reached the phase',
      STARTED_PHASES_LOCKED,
      "The process has already reached this phase, so it can't be deleted.",
    ],
    ['anything else fails', 'Network down', 'The phase was not deleted.'],
  ])('stays on the phase when %s', (_, message, shown) => {
    renderSection();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Delete phase' }));

    act(() => {
      mutation.hook.onError?.(new Error(message));
      lastCall().callbacks.onError();
    });

    expect(toast.error).toHaveBeenCalledWith(shown);
    expect(logger.error).toHaveBeenCalledOnce();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('says why a blocked phase cannot be deleted', () => {
    renderSection({ block: 'onlyPhase' });

    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Delete this phase',
    });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-describedby')).toBe(
      screen.getByText(
        "A process needs at least one phase, so this one can't be deleted.",
      ).id,
    );
  });
});
