import type { ProjectStatusKind } from '@op/common/client';
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import type { ProjectSteward } from '../ProjectStewardLink';
import { defaultPhasesFixture, statusFixture } from '../projectFixture';
import { ProjectUpdateComposer } from './ProjectUpdateComposer';

const toSteward = (id: string, name: string): ProjectSteward => ({
  id,
  name,
  slug: id,
  bio: null,
  avatarImage: null,
});

const gardenClub = toSteward('organization-profile-1', 'Garden Club');
const seedLibrary = toSteward('organization-profile-2', 'Seed Library');

type MutationOptions = {
  onSuccess?: (data: unknown, variables: unknown, context: unknown) => void;
};

type SetStatusOptions = {
  onSuccess: (result: unknown) => void;
  onError: (error: Error, variables: unknown) => void;
};

const { mutate, setStatus, setStatusOptions, toast, useCreatePostMutation } =
  vi.hoisted(() => {
    const mutate = vi.fn();

    return {
      mutate,
      setStatus: vi.fn(),
      /** The options the composer gave `projects.setStatus.useMutation`. */
      setStatusOptions: { current: null as SetStatusOptions | null },
      toast: Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
      }),
      // The post is created at once, as the API would, so the composer goes on.
      useCreatePostMutation: (options?: MutationOptions) => ({
        mutate: (variables: unknown) => {
          mutate(variables);
          options?.onSuccess?.({ id: 'post-1' }, variables, undefined);
        },
        isPending: false,
      }),
    };
  });

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      projects: {
        get: { invalidate: vi.fn() },
        listStatusUpdates: { invalidate: vi.fn() },
        listHistory: { invalidate: vi.fn() },
      },
    }),
    organization: {
      createPost: { useMutation: () => ({ mutate, isPending: false }) },
    },
    posts: { createPost: { useMutation: useCreatePostMutation } },
    projects: {
      setStatus: {
        useMutation: (options: SetStatusOptions) => {
          setStatusOptions.current = options;
          return { mutate: setStatus };
        },
      },
    },
  },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({
    user: {
      currentProfileId: 'profile-1',
      currentProfile: { id: 'profile-1', name: 'Ada' },
      isAnonymous: false,
    },
  }),
}));

vi.mock('@/hooks/useFileUpload', () => ({
  useFileUpload: () => ({
    filePreviews: [],
    clearFiles: vi.fn(),
    getUploadedAttachmentIds: () => [],
    hasUploadedFiles: () => false,
    uploadFile: vi.fn(),
    removeFile: vi.fn(),
  }),
}));

vi.mock('@/components/OrganizationAvatar', () => ({
  OrganizationAvatar: () => null,
}));

vi.mock('@/components/LinkPreview', () => ({ LinkPreview: () => null }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const renderComposer = (
  authors: [ProjectSteward, ...ProjectSteward[]] = [gardenClub],
  onHold = false,
  status: ProjectStatusKind = 'in_progress',
) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectUpdateComposer
        projectId="project-1"
        profileId="project-profile"
        status={statusFixture(status)}
        phase={statusFixture('in_progress')}
        onHold={onHold}
        phases={defaultPhasesFixture}
        authors={authors}
      />
    </NextIntlClientProvider>,
  );

const getSetStatusOptions = (): SetStatusOptions => {
  if (!setStatusOptions.current) {
    throw new Error('The composer has no setStatus mutation');
  }
  return setStatusOptions.current;
};

describe('ProjectUpdateComposer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('names the field, stops it at 480 and says which organization posts', () => {
    renderComposer();

    const field = screen.getByRole('textbox', { name: 'Post an update' });
    expect(field.getAttribute('maxlength')).toBe('480');
    expect(screen.getByText('0/480')).toBeTruthy();
    expect(field.getAttribute('title')).toBe('Posting as Garden Club');
  });

  it('shows no organization select when the person may post as one organization, and posts as it', async () => {
    renderComposer();

    expect(screen.queryByRole('combobox', { name: 'Post as' })).toBeNull();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The beds are in.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ authorProfileId: 'organization-profile-1' }),
    );
  });

  it('offers each organization the person may post as, starts with the first, and posts as the chosen one', async () => {
    renderComposer([gardenClub, seedLibrary]);

    const select = screen.getByRole('combobox', { name: 'Post as' });
    expect(
      Array.from(select.querySelectorAll('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual(['Garden Club', 'Seed Library']);
    expect(select).toHaveProperty('value', 'organization-profile-1');

    await userEvent.selectOptions(select, 'organization-profile-2');
    expect(
      screen
        .getByRole('textbox', { name: 'Post an update' })
        .getAttribute('title'),
    ).toBe('Posting as Seed Library');

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'Seeds are sorted.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Seeds are sorted.',
        authorProfileId: 'organization-profile-2',
      }),
    );
  });

  it('shows a toast and focuses the field on an empty submit, and posts nothing', async () => {
    renderComposer();

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    const field = screen.getByRole('textbox', { name: 'Post an update' });
    expect(toast).toHaveBeenCalledWith('Write a line or two first.');
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('posts the text on the project profile', async () => {
    renderComposer();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The beds are in.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'The beds are in.',
        profileId: 'project-profile',
      }),
    );
  });

  it('offers to stay, then the later phases, then the earlier ones, then a hold, then dropping the project', () => {
    renderComposer();

    const select = screen.getByRole('combobox', { name: 'Phase' });
    expect(
      Array.from(select.querySelectorAll('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual([
      'Stay in In progress',
      'Move to Complete',
      'Move to Not started',
      'Put on hold',
      'Drop the project',
    ]);
  });

  it('offers Resume in place of Put on hold while the project is on hold', () => {
    renderComposer([gardenClub], true);

    const select = screen.getByRole('combobox', { name: 'Phase' });
    expect(
      Array.from(select.querySelectorAll('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual([
      'Stay in In progress',
      'Move to Complete',
      'Move to Not started',
      'Resume',
      'Drop the project',
    ]);
  });

  it('puts the project on hold with the new post and says the lists show it', async () => {
    renderComposer();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'Put on hold',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'Waiting for the permit.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(setStatus).toHaveBeenCalledWith({
      projectId: 'project-1',
      status: 'on_hold',
      postId: 'post-1',
    });
    const callbacks = getSetStatusOptions();
    callbacks.onSuccess({ status: statusFixture('in_progress'), onHold: true });
    expect(toast.success).toHaveBeenCalledWith('Update posted', {
      description:
        'The project is on hold. The Projects tab and the directory show it.',
    });
  });

  it('drops the project with the new post and says the lists show it', async () => {
    renderComposer();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'Drop the project',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The funding ended.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(setStatus).toHaveBeenCalledWith({
      projectId: 'project-1',
      status: 'dropped',
      postId: 'post-1',
    });
    const callbacks = getSetStatusOptions();
    callbacks.onSuccess({ status: statusFixture('dropped'), onHold: false });
    expect(toast.success).toHaveBeenCalledWith('Update posted', {
      description:
        'The project is dropped. The Projects tab and the directory show it.',
    });
  });

  it('says a drop failed after the post, with a retry, even when the composer is gone', async () => {
    const { unmount } = renderComposer();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'Drop the project',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The funding ended.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    unmount();

    const change = {
      projectId: 'project-1',
      status: 'dropped',
      postId: 'post-1',
    };
    getSetStatusOptions().onError(new Error('Server error'), change);

    expect(toast.error).toHaveBeenCalledWith(
      'The update was posted, but the phase did not change.',
      { action: { label: 'Try again', onClick: expect.any(Function) } },
    );
    const [, { action }] = toast.error.mock.calls[0] ?? [];
    action.onClick();
    expect(setStatus).toHaveBeenLastCalledWith(change);
  });

  it('offers a dropped project the phase it was dropped in first, then the later and earlier phases, and no hold or drop', () => {
    renderComposer([gardenClub], false, 'dropped');

    const select = screen.getByRole('combobox', { name: 'Phase' });
    expect(
      Array.from(select.querySelectorAll('option')).map(
        (option) => option.textContent,
      ),
    ).toEqual([
      'Keep it dropped',
      'Move to In progress',
      'Move to Complete',
      'Move to Not started',
    ]);
  });

  it('resumes the project in its phase with the new post', async () => {
    renderComposer([gardenClub], true);

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'Resume',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The permit came.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(setStatus).toHaveBeenCalledWith({
      projectId: 'project-1',
      status: 'in_progress',
      postId: 'post-1',
    });
    const callbacks = getSetStatusOptions();
    callbacks.onSuccess({
      status: statusFixture('in_progress'),
      onHold: false,
    });
    expect(toast.success).toHaveBeenCalledWith('Update posted', {
      description: 'The project is under way again.',
    });
  });

  it('says the update reaches followers when the phase stays', async () => {
    renderComposer();

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'Still digging.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    expect(setStatus).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Update posted', {
      description: 'Everyone following this project will see it.',
    });
  });

  it('sets the chosen phase with the new post, and offers a retry when that fails', async () => {
    renderComposer();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'complete',
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'All done.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    const change = {
      projectId: 'project-1',
      status: 'complete',
      postId: 'post-1',
    };
    expect(setStatus).toHaveBeenCalledWith(change);
    const callbacks = getSetStatusOptions();

    callbacks.onSuccess({ status: statusFixture('complete') });
    expect(toast.success).toHaveBeenCalledWith('Update posted', {
      description:
        'Moved to Complete. The Projects tab and the directory show it.',
    });

    callbacks.onError(new Error('Server error'), change);
    expect(toast.error).toHaveBeenCalledWith(
      'The update was posted, but the phase did not change.',
      { action: { label: 'Try again', onClick: expect.any(Function) } },
    );
    const [, { action }] = toast.error.mock.calls[0] ?? [];
    action.onClick();
    expect(setStatus).toHaveBeenCalledTimes(2);
    expect(setStatus).toHaveBeenLastCalledWith(change);
  });
});
