// @vitest-environment jsdom
import type { ProjectWithAccess } from '@op/api/encoders';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type * as React from 'react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectStewardsSection } from './ProjectStewardsSection';
import { editableProject } from './projectFixture';

const { addMutate, removeMutate, account } = vi.hoisted(() => ({
  addMutate: vi.fn(),
  removeMutate: vi.fn(),
  account: {
    organizationUsers: [] as Array<{
      organization: {
        profile: { id: string; name: string; avatarImage: null };
      };
      permissions: { profile: { create: boolean } };
    }>,
  },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ projects: { get: { setData: vi.fn() } } }),
    projects: {
      addStewards: {
        useMutation: () => ({ mutate: addMutate, isPending: false }),
      },
      removeStewards: {
        useMutation: () => ({ mutate: removeMutate, isPending: false }),
      },
    },
  },
}));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({ user: account }),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  Link: (props: React.ComponentProps<'a'>) => <a {...props} />,
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const [gardenClub] = editableProject.stewards;

const steward = (
  name: string,
  acceptedAt: string | null,
): ProjectWithAccess['stewards'][number] => ({
  id: `${name.toLowerCase().replaceAll(' ', '-')}-profile`,
  name,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  type: 'org',
  bio: null,
  avatarImage: null,
  acceptedAt,
});

const Harness = ({ project }: { project: ProjectWithAccess }) => {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectStewardsSection
        project={project}
        isEditing={isEditing}
        canStartEditing={!isEditing}
        onEditingChange={setIsEditing}
      />
    </NextIntlClientProvider>
  );
};

describe('ProjectStewardsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    account.organizationUsers = [];
  });

  afterEach(cleanup);

  it('offers Edit only to a project Admin', () => {
    render(
      <Harness
        project={{
          ...editableProject,
          access: { update: true, delete: true, admin: false },
        }}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('removes an ask and a steward, but never the last accepted steward', async () => {
    render(
      <Harness
        project={{
          ...editableProject,
          stewards: [
            ...editableProject.stewards,
            steward('Food Bank', '2026-12-02T10:00:00.000Z'),
            steward('Tool Library', null),
          ],
        }}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByText('Asked to accept')).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Tool Library' }),
    );

    expect(removeMutate).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        stewardProfileIds: ['tool-library-profile'],
      },
      expect.anything(),
    );

    cleanup();
    render(<Harness project={editableProject} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(
      screen.queryByRole('button', { name: `Remove ${gardenClub?.name}` }),
    ).toBeNull();
  });

  it('adds one of the person’s organizations that does not steward the project yet', async () => {
    account.organizationUsers = [
      {
        organization: {
          profile: {
            id: gardenClub?.id ?? '',
            name: 'Garden Club',
            avatarImage: null,
          },
        },
        permissions: { profile: { create: true } },
      },
      {
        organization: {
          profile: {
            id: 'tool-library-profile',
            name: 'Tool Library',
            avatarImage: null,
          },
        },
        permissions: { profile: { create: false } },
      },
    ];
    render(<Harness project={editableProject} />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.type(screen.getByLabelText('Add a steward'), 'Too');

    expect(screen.queryByRole('option', { name: 'Garden Club' })).toBeNull();
    await userEvent.click(
      await screen.findByRole('option', { name: 'Tool Library' }),
    );

    expect(addMutate).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        stewardProfileIds: ['tool-library-profile'],
      },
      expect.anything(),
    );
  });

  it('closes the edit mode with Done', async () => {
    render(<Harness project={editableProject} />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });
});
