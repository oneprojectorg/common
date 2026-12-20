import { DropdownMenu, DropdownMenuContent } from '@op/sense/DropdownMenu';
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectRemoveMenuItem } from './ProjectRemoveMenuItem';
import { editableProject, statusFixture } from './projectFixture';

const { listProfilePosts, restore } = vi.hoisted(() => ({
  listProfilePosts: vi.fn(),
  restore: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    posts: {
      listProfilePosts: { useSuspenseQuery: listProfilePosts },
    },
    projects: {
      restore: {
        useMutation: () => ({ mutate: restore, isPending: false }),
      },
    },
  },
}));

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const renderItem = (project = editableProject) => {
  const onRemoveSelect = vi.fn();
  const onArchiveSelect = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <ProjectRemoveMenuItem
            project={project}
            onRemoveSelect={onRemoveSelect}
            onArchiveSelect={onArchiveSelect}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </NextIntlClientProvider>,
  );

  return { onRemoveSelect, onArchiveSelect };
};

describe('ProjectRemoveMenuItem', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('offers Remove while the project has no updates', () => {
    listProfilePosts.mockReturnValue([{ items: [] }]);
    renderItem();

    const item = screen.getByRole('menuitem', { name: 'Remove project' });
    expect(item.getAttribute('aria-disabled')).toBeNull();
  });

  it('offers Archive when the project has updates', () => {
    listProfilePosts.mockReturnValue([{ items: [{ id: 'post-1' }] }]);
    renderItem();

    expect(
      screen.getByRole('menuitem', { name: 'Archive project' }),
    ).not.toBeNull();
  });

  it('opens the Archive dialog from Archive', async () => {
    listProfilePosts.mockReturnValue([{ items: [{ id: 'post-1' }] }]);
    const { onArchiveSelect, onRemoveSelect } = renderItem();

    await userEvent
      .setup()
      .click(screen.getByRole('menuitem', { name: 'Archive project' }));

    expect(onArchiveSelect).toHaveBeenCalledTimes(1);
    expect(onRemoveSelect).not.toHaveBeenCalled();
  });

  it('offers only Restore on an archived project, and restores at once', async () => {
    renderItem({ ...editableProject, status: statusFixture('archived') });

    expect(
      screen.queryByRole('menuitem', { name: 'Archive project' }),
    ).toBeNull();
    expect(
      screen.queryByRole('menuitem', { name: 'Remove project' }),
    ).toBeNull();
    await userEvent
      .setup()
      .click(screen.getByRole('menuitem', { name: 'Restore project' }));

    expect(restore).toHaveBeenCalledWith({
      projectId: editableProject.id,
      authorProfileId: editableProject.updateAuthorProfileIds[0],
    });
    expect(listProfilePosts).not.toHaveBeenCalled();
  });

  it('offers nothing to a viewer who cannot delete', () => {
    renderItem({
      ...editableProject,
      status: statusFixture('archived'),
      access: { update: true, delete: false, admin: false },
    });

    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('shows Remove disabled when the updates read fails', () => {
    listProfilePosts.mockImplementation(() => {
      throw Object.assign(new Error('denied'), {
        data: { httpStatus: 403 },
      });
    });
    renderItem();

    const item = screen.getByRole('menuitem', { name: 'Remove project' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
  });
});
