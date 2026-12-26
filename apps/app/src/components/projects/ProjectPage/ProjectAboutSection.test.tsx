// @vitest-environment jsdom
import type { ProjectWithAccess } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectAboutSection } from './ProjectAboutSection';
import { editableProject } from './projectFixture';

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { get: { setData: vi.fn() } } }),
    projects: {
      update: { useMutation: () => ({ mutate, isPending: false }) },
    },
  },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const Harness = ({
  project = editableProject,
}: {
  project?: ProjectWithAccess;
}) => {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectAboutSection
        project={project}
        isEditing={isEditing}
        canStartEditing={!isEditing}
        onEditingChange={setIsEditing}
      />
    </NextIntlClientProvider>
  );
};

describe('ProjectAboutSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutate.mockImplementation(
      (_input: unknown, options?: { onSuccess?: () => void }) =>
        options?.onSuccess?.(),
    );
  });

  afterEach(cleanup);

  it('shows the amount and the categories of the proposal the project came from', () => {
    render(
      <Harness
        project={{
          ...editableProject,
          amount: { amount: 22000, currency: 'USD' },
          categories: ['Parks'],
        }}
      />,
    );

    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByText('$22,000')).toBeTruthy();
    expect(screen.getByText('Parks')).toBeTruthy();
  });

  it('blocks Done on an invalid link and shows the error at the field', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const link = screen.getByLabelText('Link');
    await userEvent.clear(link);
    await userEvent.type(link, 'not a link');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.getByRole('alert').textContent).toBe(
      'Enter a full link that starts with https://.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Link'));
    expect(mutate).not.toHaveBeenCalled();
  });

  it('saves empty fields as null and closes the edit mode', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.clear(screen.getByLabelText('Description'));
    await userEvent.clear(screen.getByLabelText('Link'));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(mutate).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        description: null,
        website: null,
      },
      expect.anything(),
    );
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit' }),
    );
  });

  it('focuses the description when the edit mode opens', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(document.activeElement).toBe(screen.getByLabelText('Description'));
  });

  it('closes without saving on Escape', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.type(screen.getByLabelText('Description'), ' more');
    await userEvent.keyboard('{Escape}');

    expect(mutate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Edit' }),
    );
  });
});
