// @vitest-environment jsdom
import type { ProjectWithAccess } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectStewardshipAsks } from './ProjectStewardshipAsks';
import { editableProject } from './projectFixture';

const { acceptMutate, removeMutate } = vi.hoisted(() => ({
  acceptMutate: vi.fn(),
  removeMutate: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { get: { invalidate: vi.fn() } } }),
    projects: {
      acceptStewardships: {
        useMutation: () => ({ mutate: acceptMutate, isPending: false }),
      },
      removeStewards: {
        useMutation: () => ({ mutate: removeMutate, isPending: false }),
      },
    },
  },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const pendingSteward = (
  name: string,
): ProjectWithAccess['stewards'][number] => ({
  id: `${name.toLowerCase().replaceAll(' ', '-')}-profile`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  type: 'org',
  bio: null,
  avatarImage: null,
  acceptedAt: null,
});

const viewerProject = (
  answerableStewardProfileIds: string[],
): ProjectWithAccess => ({
  ...editableProject,
  access: {
    update: false,
    delete: false,
    admin: false,
    setUpdateCadence: false,
  },
  stewards: [
    ...editableProject.stewards,
    pendingSteward('Tool Library'),
    pendingSteward('Food Bank'),
  ],
  answerableStewardProfileIds,
});

const renderAsks = (project: ProjectWithAccess) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectStewardshipAsks project={project} />
    </NextIntlClientProvider>,
  );

describe('ProjectStewardshipAsks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('shows only the asks the viewer may answer', () => {
    renderAsks(viewerProject(['tool-library-profile']));

    expect(screen.getByText('Asked to co-steward')).toBeTruthy();
    expect(screen.getByText('Tool Library')).toBeTruthy();
    expect(screen.queryByText('Food Bank')).toBeNull();
  });

  it('renders nothing when the viewer may answer no ask', () => {
    const { container } = renderAsks(viewerProject([]));

    expect(container.textContent).toBe('');
  });

  it('accepts the ask for the organization', async () => {
    renderAsks(viewerProject(['tool-library-profile']));

    await userEvent.click(screen.getByRole('button', { name: 'Accept' }));

    expect(acceptMutate).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        stewardProfileIds: ['tool-library-profile'],
      },
      expect.anything(),
    );
    expect(removeMutate).not.toHaveBeenCalled();
  });

  it('declines the ask by removing the link', async () => {
    renderAsks(viewerProject(['tool-library-profile']));

    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));

    expect(removeMutate).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        stewardProfileIds: ['tool-library-profile'],
      },
      expect.anything(),
    );
    expect(acceptMutate).not.toHaveBeenCalled();
  });
});
