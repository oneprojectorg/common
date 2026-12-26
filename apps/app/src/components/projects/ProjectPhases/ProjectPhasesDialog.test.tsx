import type { ProjectPhaseStatus } from '@op/common/client';
// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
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
    data: { httpStatus: number; details: Record<string, unknown> };

    constructor(details: Record<string, unknown>) {
      super('Conflict');
      this.data = { httpStatus: 409, details };
    }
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

const renderDialog = (
  phases: ProjectPhaseStatus[] = defaultPhasesFixture,
  projectCountsByPhaseId?: Map<string, number>,
) => {
  const onOpenChange = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectPhasesDialog
        processInstanceId="process-1"
        processName="Neighbourhood budget"
        phases={phases}
        projectCountsByPhaseId={projectCountsByPhaseId}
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

const fourPhases: ProjectPhaseStatus[] = [
  { id: 'not_started', label: null, kind: 'not_started', color: null },
  { id: 'a1b2c3d4', label: 'Design', kind: 'in_progress', color: null },
  { id: 'in_progress', label: null, kind: 'in_progress', color: 'blue' },
  { id: 'complete', label: null, kind: 'complete', color: null },
];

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
    expect(getNames()).toEqual(['Not started', 'In progress', 'Complete']);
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
        { id: 'not_started', label: null, color: null },
        { id: 'in_progress', label: 'Construction', color: null },
        { id: 'complete', label: null, color: null },
      ],
    });

    getOptions().onSuccess?.();
    expect(toast.success).toHaveBeenCalledWith('Phases saved', {
      description: 'The list, the project pages and the composer use them.',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('has no menu for what a phase means, and says what the first and last phase mean', () => {
    renderDialog();

    expect(screen.queryByRole('button', { name: /means/ })).toBeNull();
    expect(
      screen.getByText(
        'The steps a project moves through, first to last. Name them the way the work goes, like Design, Procurement or Construction. A new phase goes in before the last one. Click the dot beside a phase to change its color. The first phase means not started and the last means done; a project in the last phase owes no more updates.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'On hold and Dropped are not phases. A project can be put on hold or dropped at any phase, with the update that explains it.',
      ),
    ).toBeTruthy();
  });

  it('adds a phase before the last one, and focuses its name', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add a phase' }));
    await user.keyboard('Procurement');

    expect(getNames()).toEqual([
      'Not started',
      'In progress',
      'Procurement',
      'Complete',
    ]);
    expect(
      screen.getByRole('button', { name: 'Reset to default' }),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(getNames()).toEqual(['Not started', 'In progress', 'Complete']);
  });

  it('keeps the first and the last phase, and removes a phase between', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    const first = screen.getByRole('button', {
      name: 'Every path keeps its first phase',
    });
    const last = screen.getByRole('button', {
      name: 'Every path keeps its last phase',
    });
    expect(first.getAttribute('aria-disabled')).toBe('true');
    expect(last.getAttribute('aria-disabled')).toBe('true');

    await user.click(first);
    expect(getNames()).toHaveLength(4);

    await user.click(screen.getByRole('button', { name: 'Remove Design' }));
    expect(getNames()).toEqual(['Not started', 'In progress', 'Complete']);
  });

  it('names the projects at a phase in its remove button', () => {
    renderDialog(
      fourPhases,
      new Map([
        ['a1b2c3d4', 2],
        ['in_progress', 1],
      ]),
    );

    expect(
      screen.getByRole('button', { name: 'Remove Design, 2 projects at it' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Remove In progress, 1 project at it',
      }),
    ).toBeTruthy();
  });

  it('picks a color from the dot of a phase, and clears it with Default', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    const dot = screen.getByRole('button', {
      name: 'Change color of Design',
    });
    expect(dot.getAttribute('aria-expanded')).toBe('false');
    await user.click(dot);
    expect(dot.getAttribute('aria-expanded')).toBe('true');

    const colors = await screen.findByRole('radiogroup', { name: 'Color' });
    expect(
      within(colors)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('aria-label')),
    ).toEqual([
      'Default',
      'Red',
      'Orange',
      'Yellow',
      'Green',
      'Teal',
      'Blue',
      'Purple',
      'Gray',
    ]);
    await user.click(within(colors).getByRole('radio', { name: 'Purple' }));

    await user.click(
      screen.getByRole('button', { name: 'Change color of In progress' }),
    );
    await user.click(
      within(
        await screen.findByRole('radiogroup', { name: 'Color' }),
      ).getByRole('radio', { name: 'Default' }),
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(getSavedInput()).toEqual({
      processInstanceId: 'process-1',
      phases: [
        { id: 'not_started', label: null, color: null },
        { id: 'a1b2c3d4', label: 'Design', color: 'purple' },
        { id: 'in_progress', label: null, color: null },
        { id: 'complete', label: null, color: null },
      ],
    });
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

  it('keeps the stored text of a phase that does not match the translated default', async () => {
    renderDialog([
      {
        id: 'not_started',
        label: 'Nicht begonnen',
        kind: 'not_started',
        color: null,
      },
      { id: 'a1b2c3d4', label: 'Design', kind: 'complete', color: 'teal' },
    ]);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(getSavedInput()).toEqual({
      processInstanceId: 'process-1',
      phases: [
        { id: 'not_started', label: 'Nicht begonnen', color: null },
        { id: 'a1b2c3d4', label: 'Design', color: 'teal' },
      ],
    });
  });

  it('says why the server keeps a removed phase', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Remove Design' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    getOptions().onError?.(
      new ConflictResponse({ reason: 'phase_in_use', projectCount: 2 }),
    );

    expect(
      await screen.findByText(
        '2 projects are in a phase you removed, or were in it before. Keep that phase. You can rename it.',
      ),
    ).toBeTruthy();
  });

  it('says which phase holds the projects when the server refuses a change of the first or last phase', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Reset to default' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    getOptions().onError?.(
      new ConflictResponse({
        reason: 'phase_kind_in_use',
        projectCount: 1,
        phaseId: 'in_progress',
      }),
    );

    expect((await screen.findByRole('alert')).textContent).toBe(
      '1 project is at In progress. Move them first, then change which phase is first or last.',
    );
  });

  it('offers Reset to default only while the list differs, and puts the default back', async () => {
    renderDialog();
    const user = userEvent.setup();
    expect(
      screen.queryByRole('button', { name: 'Reset to default' }),
    ).toBeNull();

    const [first] = screen.getAllByRole('textbox', { name: 'Phase name' });
    if (!first) {
      throw new Error('No first phase');
    }
    await user.type(first, ' soon');
    await user.click(
      screen.getByRole('button', { name: 'Change color of Not started soon' }),
    );
    await user.click(
      within(
        await screen.findByRole('radiogroup', { name: 'Color' }),
      ).getByRole('radio', { name: 'Red' }),
    );
    await user.click(screen.getByRole('button', { name: 'Reset to default' }));

    expect(getNames()).toEqual(['Not started', 'In progress', 'Complete']);
    expect(
      screen.queryByRole('button', { name: 'Reset to default' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(getSavedInput()).toMatchObject({
      phases: [
        { id: 'not_started', label: null, color: null },
        { id: 'in_progress', label: null, color: null },
        { id: 'complete', label: null, color: null },
      ],
    });
  });

  it('turns Add off at ten phases and says why', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();
    const add = screen.getByRole('button', { name: 'Add a phase' });

    for (let count = 4; count < 10; count += 1) {
      await user.click(add);
      await user.keyboard(`Phase ${count}`);
    }

    expect(getNames()).toHaveLength(10);
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(add.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(add.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('A path has at most 10 phases.');

    await user.click(add);
    expect(getNames()).toHaveLength(10);
  });

  it('moves the color with the arrow keys and keeps the swatches open, and picks and closes with Enter or Space', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();
    const dot = screen.getByRole('button', { name: 'Change color of Design' });

    await user.click(dot);
    const colors = await screen.findByRole('radiogroup', { name: 'Color' });
    within(colors).getByRole('radio', { name: 'Default' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(
      within(colors)
        .getByRole('radio', { name: 'Red' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(dot.getAttribute('aria-expanded')).toBe('true');

    await user.keyboard('{ArrowRight}{Enter}');
    expect(dot.getAttribute('aria-expanded')).toBe('false');

    await user.click(dot);
    const reopened = await screen.findByRole('radiogroup', { name: 'Color' });
    within(reopened).getByRole('radio', { name: 'Orange' }).focus();
    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(dot.getAttribute('aria-expanded')).toBe('false');

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(getSavedInput()).toMatchObject({
      phases: expect.arrayContaining([
        { id: 'a1b2c3d4', label: 'Design', color: 'yellow' },
      ]),
    });
  });

  it('keeps focus in the dialog, on the first phase name, after Reset to default', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Reset to default' }));

    const [first] = screen.getAllByRole('textbox', { name: 'Phase name' });
    expect(document.activeElement).toBe(first);
    expect(
      screen.getByRole('dialog', { name: 'Phases' }).contains(first ?? null),
    ).toBe(true);
  });

  it('names the swatches popover after its phase', async () => {
    renderDialog(fourPhases);
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Change color of Design' }),
    );

    expect(
      await screen.findByRole('dialog', { name: 'Color of Design' }),
    ).toBeTruthy();
  });
});
