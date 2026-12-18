// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { CreateProjectFlow } from './CreateProjectFlow';

const { create, uploadProjectCover, replace, push, toast, capture } =
  vi.hoisted(() => ({
    create: vi.fn(),
    uploadProjectCover: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    toast: Object.assign(vi.fn(), {
      error: vi.fn(),
      success: vi.fn(),
      info: vi.fn(),
    }),
    capture: vi.fn(),
  }));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({ client: { projects: { create: { mutate: create } } } }),
    taxonomy: {
      getGeoNames: {
        useQuery: () => ({ data: undefined, isFetching: false }),
      },
    },
  },
}));

vi.mock('./uploadProjectCover', () => ({ uploadProjectCover }));

vi.mock('@/utils/UserProvider', () => ({
  useRequiredUser: () => ({
    user: {
      profile: { id: 'profile-1', name: 'Alice', avatarImage: null },
    },
  }),
}));

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

vi.mock('posthog-js/react', () => ({ usePostHog: () => ({ capture }) }));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/en/projects/new',
}));

const project = {
  id: 'project-1',
  profileId: 'project-profile-1',
  slug: 'community-garden',
};

const renderAtDetails = async ({ name = 'Community garden' } = {}) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <CreateProjectFlow />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

  await userEvent.click(screen.getByRole('radio', { name: /From scratch/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  if (name) {
    await userEvent.type(screen.getByLabelText('Name'), name);
  }
};

const createButton = () =>
  screen.getByRole('button', { name: 'Create project' });

describe('CreateProjectFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no object URLs; the cover preview needs one.
    URL.createObjectURL = vi.fn(() => 'blob:cover');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(cleanup);

  it('creates the project and opens its page', async () => {
    create.mockResolvedValue(project);
    await renderAtDetails();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden'),
    );
    expect(create).toHaveBeenCalledWith({
      name: 'Community garden',
      description: undefined,
      website: undefined,
      location: undefined,
    });
    expect(uploadProjectCover).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description: 'The page says it did not come from a decision process.',
    });
  });

  it('sends one create when the button is pressed twice', async () => {
    create.mockReturnValue(new Promise(() => {}));
    await renderAtDetails();

    const button = createButton();
    await userEvent.click(button);
    await userEvent.click(button);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('keeps the form filled when the create fails', async () => {
    create.mockRejectedValue(new Error('boom'));
    await renderAtDetails();

    await userEvent.click(createButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The project could not be created. Try again.',
      ),
    );
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe(
      'Community garden',
    );
    await waitFor(() =>
      expect(createButton().hasAttribute('disabled')).toBe(false),
    );
    await waitFor(() => expect(document.activeElement).toBe(createButton()));
  });

  it('asks for a name and focuses the field when it is empty', async () => {
    await renderAtDetails({ name: '' });

    await userEvent.click(createButton());

    expect(screen.getByRole('alert').textContent).toBe(
      'Give the project a name.',
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    expect(create).not.toHaveBeenCalled();
  });

  it('does not create the project on Enter in the location search', async () => {
    create.mockResolvedValue(project);
    await renderAtDetails();

    await userEvent.type(
      screen.getByRole('combobox', { name: 'Location' }),
      'Main Street{Enter}',
    );

    expect(create).not.toHaveBeenCalled();
  });

  it('opens the project page when only the cover photo fails', async () => {
    create.mockResolvedValue(project);
    uploadProjectCover.mockRejectedValue(new Error('upload failed'));
    await renderAtDetails();

    const fileInput =
      document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) {
      throw new Error('No cover file input');
    }
    await userEvent.upload(
      fileInput,
      new File(['image'], 'cover.png', { type: 'image/png' }),
    );
    await userEvent.click(createButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/projects/community-garden'),
    );
    expect(uploadProjectCover).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: 'project-profile-1' }),
    );
    expect(toast.success).toHaveBeenCalledWith('Project created', {
      description:
        'The cover photo was not saved. You can add it on the project page.',
    });
  });

  it('stays on step 1 for a selected proposal', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={en}>
          <CreateProjectFlow />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await userEvent.click(
      screen.getByRole('radio', { name: /A selected proposal/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(toast.info).toHaveBeenCalledWith('Not built yet');
    expect(capture).toHaveBeenCalledWith('project_unbuilt_action_selected', {
      action: 'wizard_source_proposal',
    });
    expect(screen.queryByLabelText('Name')).toBeNull();
  });
});
