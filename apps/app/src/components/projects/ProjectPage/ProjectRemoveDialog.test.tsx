// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectRemoveDialog } from './ProjectRemoveDialog';
import { editableProject } from './projectFixture';

const {
  deleteProject,
  push,
  refresh,
  toastNeutral,
  toastError,
  invalidatePosts,
  ConflictResponse,
} = vi.hoisted(() => ({
  deleteProject: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  toastNeutral: vi.fn(),
  toastError: vi.fn(),
  invalidatePosts: vi.fn(),
  ConflictResponse: class extends Error {
    data = { httpStatus: 409 };
  },
}));

vi.mock('@op/api/client', () => ({
  isTRPCClientError: (error: unknown) => error instanceof ConflictResponse,
  trpc: {
    useUtils: () => ({
      posts: { listProfilePosts: { invalidate: invalidatePosts } },
    }),
    projects: {
      delete: {
        useMutation: (options: {
          onSuccess: () => void;
          onError: (error: Error) => void;
        }) => ({
          isPending: false,
          mutate: async (input: unknown) => {
            try {
              await deleteProject(input);
              options.onSuccess();
            } catch (error) {
              options.onError(error instanceof Error ? error : new Error());
            }
          },
        }),
      },
    },
  },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@op/sense/Toast', () => ({
  toast: Object.assign(toastNeutral, { error: toastError }),
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/i18n')>()),
  useRouter: () => ({ push, refresh }),
}));

const renderDialog = () => {
  const onRemoved = vi.fn();
  const onOpenChange = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectRemoveDialog
        project={editableProject}
        isOpen
        onOpenChange={onOpenChange}
        onRemoved={onRemoved}
      />
    </NextIntlClientProvider>,
  );

  return { onRemoved, onOpenChange };
};

describe('ProjectRemoveDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('removes the project, opens the projects list and drops the cached page', async () => {
    deleteProject.mockResolvedValue({ id: editableProject.id });
    const { onRemoved } = renderDialog();

    expect(screen.getByText('Remove this project?')).not.toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove project' }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith('/projects'));
    expect(refresh).toHaveBeenCalled();
    expect(deleteProject).toHaveBeenCalledWith({
      projectId: editableProject.id,
    });
    expect(toastNeutral).toHaveBeenCalledWith(
      'Project removed',
      expect.anything(),
    );
    expect(onRemoved).toHaveBeenCalled();
  });

  it('keeps the dialog open when the remove fails', async () => {
    deleteProject.mockRejectedValue(new Error('denied'));
    const { onRemoved, onOpenChange } = renderDialog();

    await userEvent.click(
      screen.getByRole('button', { name: 'Remove project' }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('The project was not removed.'),
    );
    expect(push).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('says to archive when the project got an update, and refreshes the menu', async () => {
    deleteProject.mockRejectedValue(new ConflictResponse());
    const { onRemoved } = renderDialog();

    await userEvent.click(
      screen.getByRole('button', { name: 'Remove project' }),
    );

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'This project has updates, so it can’t be removed. Archive it instead.',
      ),
    );
    expect(invalidatePosts).toHaveBeenCalledWith({
      profileId: editableProject.profileId,
    });
    expect(push).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
