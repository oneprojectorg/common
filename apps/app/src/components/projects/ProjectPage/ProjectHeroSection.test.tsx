// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectHeroSection } from './ProjectHeroSection';
import { editableProject } from './projectFixture';

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { get: { setData: vi.fn() } } }),
    projects: {
      update: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
  },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('./ProjectStewardsLine', () => ({ ProjectStewardsLine: () => null }));
vi.mock('./ProjectFollowerCount', () => ({ ProjectFollowerCount: () => null }));
vi.mock('./ProjectFollowButton', () => ({ ProjectFollowButton: () => null }));
vi.mock('./ProjectMoreMenu', () => ({ ProjectMoreMenu: () => null }));
vi.mock('./ProjectCoverControl', () => ({ ProjectCoverControl: () => null }));
vi.mock('./ProjectRemoveDialog', () => ({ ProjectRemoveDialog: () => null }));
vi.mock('./ProjectArchiveDialog', () => ({ ProjectArchiveDialog: () => null }));

const Harness = ({
  project = editableProject,
  canStartEditing = true,
}: {
  project?: typeof editableProject;
  canStartEditing?: boolean;
}) => {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectHeroSection
        project={project}
        isEditing={isEditing}
        canStartEditing={canStartEditing && !isEditing}
        onEditingChange={setIsEditing}
        onFollowersSelect={vi.fn()}
        onRemoved={vi.fn()}
      />
    </NextIntlClientProvider>
  );
};

describe('ProjectHeroSection', () => {
  afterEach(cleanup);

  it('starts a rename when a viewer who can update clicks the name', async () => {
    render(<Harness />);

    const name = screen.getByRole('button', { name: editableProject.name });
    expect(name.getAttribute('title')).toBe('Rename');

    await userEvent.click(name);

    expect(
      screen.getByRole('textbox', { name: 'Project name' }),
    ).toHaveProperty('value', editableProject.name);
  });

  it('shows the name as plain text when another section is in edit mode', () => {
    render(<Harness canStartEditing={false} />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      editableProject.name,
    );
    expect(
      screen.queryByRole('button', { name: editableProject.name }),
    ).toBeNull();
  });

  it('shows the name as plain text to a viewer who cannot update', () => {
    render(
      <Harness
        project={{
          ...editableProject,
          access: { ...editableProject.access, update: false },
        }}
      />,
    );

    expect(
      screen.queryByRole('button', { name: editableProject.name }),
    ).toBeNull();
  });
});
