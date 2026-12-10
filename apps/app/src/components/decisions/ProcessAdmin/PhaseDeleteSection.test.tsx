// @vitest-environment jsdom
import {
  CURRENT_PHASE_MISSING,
  CURRENT_PHASE_UNDELETABLE,
  STARTED_PHASES_LOCKED,
} from '@op/common/client';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { PhaseDeleteSection } from './PhaseDeleteSection';
import type { PhaseDeleteBlock } from './adminPhaseKind';

interface MutateCallbacks {
  onSuccess: () => void;
  onSettled: () => void;
}

interface DeleteHook {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}

const STARTED_MESSAGE =
  "The process has already reached this phase, so it can't be deleted.";

const { mutation, toast, logger, navigation } = vi.hoisted(() => {
  const mutation: {
    hook: DeleteHook;
    isPending: boolean;
    calls: { input: unknown; callbacks: MutateCallbacks }[];
    invalidate: () => Promise<void>;
  } = { hook: {}, isPending: false, calls: [], invalidate: vi.fn() };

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
            isPending: mutation.isPending,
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

const section = ({
  block = null,
  phaseName = 'Vote',
  disabled = false,
}: {
  block?: PhaseDeleteBlock | null;
  phaseName?: string;
  disabled?: boolean;
} = {}) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <PhaseDeleteSection
      slug="community-fund"
      phaseRowId="row-vote"
      phaseName={phaseName}
      block={block}
      disabled={disabled}
      onDeleted={onDeleted}
    />
  </NextIntlClientProvider>
);

const renderSection = (props?: Parameters<typeof section>[0]) =>
  render(section(props));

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
  mutation.isPending = false;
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

  it('deletes the phase, drops its draft and returns to the overview', () => {
    renderSection();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Delete phase' }));

    expect(lastCall().input).toEqual({ phaseId: 'row-vote' });
    expect(navigation.replace).not.toHaveBeenCalled();

    act(() => {
      mutation.hook.onSuccess?.();
      lastCall().callbacks.onSuccess();
      lastCall().callbacks.onSettled();
    });

    expect(toast.success).toHaveBeenCalledWith('Phase deleted.');
    expect(mutation.invalidate).toHaveBeenCalledWith(
      { slug: 'community-fund' },
      undefined,
      { cancelRefetch: false },
    );
    expect(onDeleted).toHaveBeenCalledOnce();
    expect(navigation.replace).toHaveBeenCalledWith(
      expect.stringMatching(/\/decisions\/community-fund$/),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each<[string, string]>([
    [STARTED_PHASES_LOCKED, STARTED_MESSAGE],
    [CURRENT_PHASE_UNDELETABLE, STARTED_MESSAGE],
    [CURRENT_PHASE_MISSING, 'The phase was not deleted.'],
    ['Network down', 'The phase was not deleted.'],
  ])('stays on the phase when the delete fails with %s', (message, shown) => {
    renderSection();
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Delete phase' }));

    act(() => {
      mutation.hook.onError?.(new Error(message));
      lastCall().callbacks.onSettled();
    });

    expect(toast.error).toHaveBeenCalledWith(shown);
    expect(mutation.invalidate).toHaveBeenCalledWith({
      slug: 'community-fund',
    });
    expect(logger.error).toHaveBeenCalledWith('Phase delete failed', {
      error: expect.any(Error),
    });
    expect(onDeleted).not.toHaveBeenCalled();
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('keeps the dialog open while the delete runs', () => {
    mutation.isPending = true;
    renderSection();
    openDialog();

    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' })
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('says it is saving while Delete phase waits for a phase save', () => {
    renderSection({ disabled: true });
    openDialog();

    const dialog = within(screen.getByRole('alertdialog'));
    expect(
      dialog.getByText('Saving…').closest('[aria-live="polite"]'),
    ).not.toBeNull();
    expect(
      dialog.getByRole<HTMLButtonElement>('button', { name: 'Delete phase' })
        .disabled,
    ).toBe(true);
  });

  it('says why in the open dialog when the phase becomes blocked', () => {
    const { rerender } = renderSection();
    openDialog();
    rerender(section({ block: { reason: 'started' } }));

    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText("This phase can't be deleted")).toBeTruthy();
    expect(
      dialog.getByText(STARTED_MESSAGE).closest('[aria-live="polite"]'),
    ).not.toBeNull();
    expect(dialog.queryByRole('button', { name: 'Delete phase' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('keeps the running delete in view when the phase becomes blocked', () => {
    mutation.isPending = true;
    const { rerender } = renderSection();
    openDialog();
    rerender(section({ block: { reason: 'started' } }));

    const dialog = within(screen.getByRole('alertdialog'));
    expect(
      dialog.getByRole<HTMLButtonElement>('button', { name: 'Cancel' })
        .disabled,
    ).toBe(true);
    expect(dialog.queryByText("This phase can't be deleted")).toBeNull();
    expect(dialog.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('explains a block the same way while a phase save runs', () => {
    renderSection({ block: { reason: 'started' }, disabled: true });
    openDialog();

    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText(STARTED_MESSAGE)).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Delete phase' })).toBeNull();
  });

  it.each<[string[], string, string[]]>([
    [
      ['Refine'],
      'Participants submit proposals in this phase, and Refine develops them. Delete that phase first.',
      ['Refine'],
    ],
    [
      ['Refine', ''],
      'Participants submit proposals in this phase, and Refine and Untitled phase develop them. Delete those phases first.',
      ['Refine', 'Untitled phase'],
    ],
  ])(
    'names the phases that would lose their proposals: %j',
    (names, message, bold) => {
      renderSection({
        block: {
          reason: 'developSource',
          dependents: names.map((name, index) => ({
            id: `row-${index}`,
            slug: `slug-${index}`,
            phaseId: `phase-${index}`,
            name,
          })),
        },
      });
      openDialog();

      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain(message);
      expect(
        Array.from(
          dialog.querySelectorAll('strong bdi'),
          (name) => name.textContent,
        ),
      ).toEqual(bold);
    },
  );

  it('disables Delete on the results phase and says why on the button', () => {
    renderSection({ block: { reason: 'results' } });
    const button = screen.getByRole('button', { name: 'Delete this phase' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    const hintId = button.getAttribute('aria-describedby');
    expect(hintId && document.getElementById(hintId)?.textContent).toBe(
      'Every process needs a results phase.',
    );

    openDialog();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mutation.calls).toEqual([]);
  });

  it.each<[string, PhaseDeleteBlock, string]>([
    [
      'onlyPhase',
      { reason: 'onlyPhase' },
      "A process needs at least one phase, so this one can't be deleted.",
    ],
    ['started', { reason: 'started' }, STARTED_MESSAGE],
    [
      'finished',
      { reason: 'finished' },
      "The process has ended, so its phases can't be deleted.",
    ],
    [
      'developSource',
      {
        reason: 'developSource',
        dependents: [
          { id: 'row-0', slug: 'slug-0', phaseId: 'phase-0', name: 'Refine' },
        ],
      },
      'Participants submit proposals in this phase, and Refine develops them. Delete that phase first.',
    ],
  ])(
    'explains why a %s phase cannot be deleted, deletes nothing and returns to Delete',
    async (_, block, message) => {
      renderSection({ block });
      const button = screen.getByRole('button', { name: 'Delete this phase' });
      expect(button.getAttribute('aria-disabled')).toBeNull();
      expect(screen.queryByText(message)).toBeNull();

      button.focus();
      openDialog();
      const dialog = screen.getByRole('alertdialog');
      expect(dialog.textContent).toContain("This phase can't be deleted");
      expect(dialog.textContent).toContain(message);
      expect(
        within(dialog).queryByRole('button', { name: 'Delete phase' }),
      ).toBeNull();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(button));
      expect(mutation.calls).toHaveLength(0);
    },
  );
});
