// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { defaultPhasesFixture } from '../ProjectPage/projectFixture';
import { ProjectPhasesDialog } from './ProjectPhasesDialog';

type MutateOptions = {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
};

const { updatePhases, toast, ConflictResponse } = vi.hoisted(() => ({
  updatePhases: vi.fn<(input: unknown, options: MutateOptions) => void>(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  ConflictResponse: class extends Error {
    data = { httpStatus: 409, details: { projectCount: 2 } };
  },
}));

vi.mock('@op/api/client', () => ({
  isTRPCClientError: (error: unknown) => error instanceof ConflictResponse,
  trpc: {
    useUtils: () => ({
      projects: {
        getPhases: { invalidate: vi.fn() },
        get: { invalidate: vi.fn() },
        list: { invalidate: vi.fn() },
      },
    }),
    projects: {
      updatePhases: {
        useMutation: () => ({ mutate: updatePhases, isPending: false }),
      },
    },
  },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('@op/logging/client', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const renderDialog = () => {
  const onOpenChange = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectPhasesDialog
        processInstanceId="process-1"
        processName="Neighbourhood budget"
        phases={defaultPhasesFixture}
        isOpen
        onOpenChange={onOpenChange}
      />
    </NextIntlClientProvider>,
  );

  return { onOpenChange };
};

const getNames = () =>
  screen
    .getAllByRole('textbox', { name: 'Phase name' })
    .map((input) => (input instanceof HTMLInputElement ? input.value : ''));

const getSavedInput = () => {
  const [input] = updatePhases.mock.calls[0] ?? [];
  return input;
};

const getOptions = (): MutateOptions => {
  const options = updatePhases.mock.calls[0]?.[1];
  if (!options) {
    throw new Error('The mutation was not called');
  }
  return options;
};

describe('ProjectPhasesDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts from the saved phases, saves a rename with the same id, and closes', async () => {
    const { onOpenChange } = renderDialog();
    const user = userEvent.setup();

    expect(
      screen.getByRole('dialog', {
        name: 'Phases',
        description:
          'The phases a project in Neighbourhood budget moves through, in order. The list, each project page and the composer use them.',
      }),
    ).toBeTruthy();
    expect(getNames()).toEqual([
      'Not started',
      'In progress',
      'Complete',
      'Dropped',
    ]);
    expect(screen.queryByRole('button', { name: 'Reset to default' })).toBe(
      null,
    );

    const [, inProgress] = screen.getAllByRole('textbox', {
      name: 'Phase name',
    });
    if (!inProgress) {
      throw new Error('No second phase');
    }
    await user.clear(inProgress);
    await user.type(inProgress, ' Construction ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(getSavedInput()).toEqual({
      processInstanceId: 'process-1',
      phases: [
        { id: 'not_started', label: null, kind: 'not_started' },
        { id: 'in_progress', label: 'Construction', kind: 'in_progress' },
        { id: 'complete', label: null, kind: 'complete' },
        { id: 'dropped', label: null, kind: 'dropped' },
      ],
    });

    getOptions().onSuccess?.();
    expect(toast.success).toHaveBeenCalledWith('Phases saved', {
      description: 'The list, the project pages and the composer use them.',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('adds a phase before the complete and dropped phases, and focuses its name', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.keyboard('Procurement');

    expect(getNames()).toEqual([
      'Not started',
      'In progress',
      'Procurement',
      'Complete',
      'Dropped',
    ]);
    expect(
      screen.getByRole('button', { name: 'Reset to default' }),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(getNames()).toHaveLength(4);
  });

  it('refuses an empty name before it saves', async () => {
    renderDialog();
    const user = userEvent.setup();
    const [first] = screen.getAllByRole('textbox', { name: 'Phase name' });
    if (!first) {
      throw new Error('No first phase');
    }

    await user.clear(first);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(updatePhases).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Give each phase a name.');
    expect(first.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(first);
  });

  it('sets what a phase means from its dot', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', {
        name: 'What In progress means: In progress',
      }),
    );
    await user.click(
      await screen.findByRole('menuitemradio', { name: 'Complete' }),
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(getSavedInput()).toMatchObject({
      phases: expect.arrayContaining([
        { id: 'in_progress', label: null, kind: 'complete' },
      ]),
    });
  });

  it('keeps the stored text of a phase that does not match the translated default', async () => {
    const onOpenChange = vi.fn();
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <ProjectPhasesDialog
          processInstanceId="process-1"
          processName="Neighbourhood budget"
          phases={[
            { id: 'not_started', label: 'Nicht begonnen', kind: 'not_started' },
            { id: 'a1b2c3d4', label: 'Design', kind: 'in_progress' },
          ]}
          isOpen
          onOpenChange={onOpenChange}
        />
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(getSavedInput()).toEqual({
      processInstanceId: 'process-1',
      phases: [
        { id: 'not_started', label: 'Nicht begonnen', kind: 'not_started' },
        { id: 'a1b2c3d4', label: 'Design', kind: 'in_progress' },
      ],
    });
  });

  it('removes a phase, and says why when the server keeps it', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Remove Dropped' }));
    expect(getNames()).toEqual(['Not started', 'In progress', 'Complete']);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    getOptions().onError?.(new ConflictResponse('In use'));

    expect(
      await screen.findByText(
        '2 projects are in a phase you removed, or were in it before. Keep that phase. You can rename it.',
      ),
    ).toBeTruthy();
  });

  it('keeps the remove buttons off at two phases', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Remove Dropped' }));
    await user.click(screen.getByRole('button', { name: 'Remove Complete' }));

    expect(
      screen
        .getAllByRole('button', { name: /^Remove / })
        .every((button) => button.hasAttribute('disabled')),
    ).toBe(true);
  });
});
