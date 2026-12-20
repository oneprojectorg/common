// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectArchiveDialog } from './ProjectArchiveDialog';
import { editableProject } from './projectFixture';

type MutateOptions = {
  onSuccess?: (data: { id: string }) => void;
  onError?: (error: Error) => void;
};

const { createPost, setStatus, toast, capture } = vi.hoisted(() => ({
  createPost: vi.fn<(input: unknown, options: MutateOptions) => void>(),
  setStatus: vi.fn<(input: unknown, options: MutateOptions) => void>(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  capture: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      projects: {
        get: { invalidate: vi.fn() },
        list: { invalidate: vi.fn() },
        listStatusUpdates: { invalidate: vi.fn() },
        listHistory: { invalidate: vi.fn() },
      },
      posts: { listProfilePosts: { invalidate: vi.fn() } },
    }),
    posts: {
      createPost: {
        useMutation: () => ({ mutate: createPost, isPending: false }),
      },
    },
    projects: {
      setStatus: {
        useMutation: () => ({ mutate: setStatus, isPending: false }),
      },
    },
  },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('posthog-js', () => ({ default: { capture } }));

vi.mock('@op/logging/client', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const renderDialog = () => {
  const onOpenChange = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectArchiveDialog
        project={editableProject}
        isOpen
        onOpenChange={onOpenChange}
      />
    </NextIntlClientProvider>,
  );

  return { onOpenChange };
};

const getOptions = (mutate: typeof createPost, call = 0): MutateOptions => {
  const options = mutate.mock.calls[call]?.[1];
  if (!options) {
    throw new Error('The mutation was not called');
  }
  return options;
};

const getNote = () => screen.getByRole('textbox', { name: 'Why?' });

describe('ProjectArchiveDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('refuses an empty reason, marks the field and focuses it', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.type(getNote(), '   ');
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    expect(
      screen.getByText('Say why. Followers will want to know.'),
    ).toBeTruthy();
    expect(getNote().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(getNote());
    expect(createPost).not.toHaveBeenCalled();
  });

  it('clears the error once a reason is typed, and counts the characters', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Archive' }));
    await user.type(getNote(), 'Closed');

    expect(
      screen.queryByText('Say why. Followers will want to know.'),
    ).toBeNull();
    expect(getNote().getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByText('6/240')).toBeTruthy();
    expect(getNote().getAttribute('maxlength')).toBe('240');
  });

  it('posts the reason, closes, then archives with the new post', async () => {
    const { onOpenChange } = renderDialog();
    const user = userEvent.setup();

    await user.type(getNote(), '  The site closed.  ');
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    expect(createPost).toHaveBeenCalledWith(
      {
        content: 'The site closed.',
        profileId: editableProject.profileId,
        authorProfileId: editableProject.updateAuthorProfileIds[0],
      },
      expect.anything(),
    );
    const postOptions = getOptions(createPost);
    postOptions.onSuccess?.({ id: 'reason-post' });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(setStatus).toHaveBeenCalledWith(
      {
        projectId: editableProject.id,
        status: 'archived',
        postId: 'reason-post',
      },
      expect.anything(),
    );
    const statusOptions = getOptions(setStatus);
    statusOptions.onSuccess?.({ id: editableProject.id });

    expect(toast.success).toHaveBeenCalledWith('Project archived', {
      description:
        'Followers see why at the top of the page. Restore it from the More menu.',
    });
    expect(capture).not.toHaveBeenCalledWith(
      'project_archive_dismissed',
      expect.anything(),
    );
  });

  it('offers a retry with the same post when the archive fails after the post', async () => {
    renderDialog();
    const user = userEvent.setup();

    await user.type(getNote(), 'Closed.');
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    const postOptions = getOptions(createPost);
    postOptions.onSuccess?.({ id: 'reason-post' });
    const statusOptions = getOptions(setStatus);
    statusOptions.onError?.(new Error('down'));

    const [message, options] = toast.error.mock.calls[0] ?? [];
    expect(message).toBe(
      'The reason was posted, but the project was not archived.',
    );
    options.action.onClick();

    expect(setStatus).toHaveBeenCalledTimes(2);
    expect(setStatus.mock.calls[1]?.[0]).toEqual({
      projectId: editableProject.id,
      status: 'archived',
      postId: 'reason-post',
    });
    expect(createPost).toHaveBeenCalledTimes(1);
  });

  it('records a dismissal on Cancel', async () => {
    const { onOpenChange } = renderDialog();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(capture).toHaveBeenCalledWith('project_archive_dismissed', {
      project_id: editableProject.id,
    });
  });
});
