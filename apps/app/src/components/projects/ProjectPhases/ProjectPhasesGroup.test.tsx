// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { defaultPhasesFixture } from '../ProjectPage/projectFixture';
import { ProjectPhasesGroup } from './ProjectPhasesGroup';

const { updatePhases, firstProjects } = vi.hoisted(() => ({
  updatePhases: vi.fn(),
  firstProjects: { items: [] as Array<{ id: string }> },
}));

vi.mock('@op/api/client', () => ({
  isTRPCClientError: () => false,
  trpc: {
    useSuspenseQueries: () => [
      [{ phases: defaultPhasesFixture }, firstProjects],
    ],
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

vi.mock('@op/sense/Toast', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock('@op/logging/client', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

/** The group inside a form, as the create sheets and the wizard hold it. */
const renderInSheetForm = () => {
  const onSheetSubmit = vi.fn((event: { preventDefault: () => void }) =>
    event.preventDefault(),
  );

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <form onSubmit={onSheetSubmit}>
        <ProjectPhasesGroup
          processInstanceId="process-1"
          processName="Neighbourhood budget"
        />
      </form>
    </NextIntlClientProvider>,
  );

  return { onSheetSubmit };
};

describe('ProjectPhasesGroup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firstProjects.items = [];
  });

  afterEach(() => {
    cleanup();
  });

  it('saves the phases from its dialog without submitting the form around it', async () => {
    const { onSheetSubmit } = renderInSheetForm();
    const user = userEvent.setup();

    expect(screen.getByRole('heading', { name: 'Phases' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(updatePhases).toHaveBeenCalledTimes(1);
    expect(onSheetSubmit).not.toHaveBeenCalled();
  });

  it('shows nothing once the process has a project', () => {
    firstProjects.items = [{ id: 'project-1' }];
    renderInSheetForm();

    expect(screen.queryByRole('heading', { name: 'Phases' })).toBeNull();
  });
});
