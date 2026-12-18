// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdateComposer } from './ProjectUpdateComposer';

const { mutate, toast, capture } = vi.hoisted(() => ({
  mutate: vi.fn(),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
  capture: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({}),
    organization: {
      createPost: { useMutation: () => ({ mutate, isPending: false }) },
    },
    posts: {
      createPost: { useMutation: () => ({ mutate, isPending: false }) },
    },
  },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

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

const renderComposer = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectUpdateComposer profileId="project-profile" />
    </NextIntlClientProvider>,
  );

describe('ProjectUpdateComposer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('names the field and counts up to 480', () => {
    renderComposer();

    expect(
      screen.getByRole('textbox', { name: 'Post an update' }),
    ).toBeTruthy();
    expect(screen.getByText('0/480')).toBeTruthy();
  });

  it('shows a message at the field on an empty submit and posts nothing', async () => {
    renderComposer();

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));

    const field = screen.getByRole('textbox', { name: 'Post an update' });
    expect(screen.getByText('Write a line or two first.')).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(mutate).not.toHaveBeenCalled();
  });

  it('clears the message when the person types', async () => {
    renderComposer();

    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Post an update' }),
      'The beds are in.',
    );

    expect(screen.queryByText('Write a line or two first.')).toBeNull();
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

  it('says a phase change is not built yet', async () => {
    renderComposer();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Phase' }),
      'hold',
    );

    expect(toast.info).toHaveBeenCalledWith('Not built yet');
    expect(capture).toHaveBeenCalledWith('project_unbuilt_action_selected', {
      action: 'update_status',
    });
  });
});
