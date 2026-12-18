import { DropdownMenu, DropdownMenuContent } from '@op/sense/DropdownMenu';
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectRemoveMenuItem } from './ProjectRemoveMenuItem';
import { editableProject } from './projectFixture';

const { listProfilePosts } = vi.hoisted(() => ({
  listProfilePosts: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    posts: {
      listProfilePosts: { useSuspenseQuery: listProfilePosts },
    },
  },
}));

const renderItem = () => {
  const onRemoveSelect = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <ProjectRemoveMenuItem
            project={editableProject}
            onRemoveSelect={onRemoveSelect}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </NextIntlClientProvider>,
  );

  return { onRemoveSelect };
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
