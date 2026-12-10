// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { NewProcessButton } from './NewProcessButton';

const { flags, push, saveWizardOrigin, ensureTemplates, createFromTemplate } =
  vi.hoisted(() => ({
    flags: new Map<string, boolean>(),
    push: vi.fn(),
    saveWizardOrigin: vi.fn(),
    ensureTemplates: vi.fn(),
    createFromTemplate: vi.fn(),
  }));

vi.mock('@/hooks/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => flags.get(key) ?? false,
}));

vi.mock('@op/hooks', () => ({ useMediaQuery: () => false }));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { listProcesses: { ensureData: ensureTemplates } },
      client: {
        decision: {
          createInstanceFromTemplate: { mutate: createFromTemplate },
        },
      },
    }),
  },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => '/org/acme',
}));

vi.mock('@/components/decisions/CreateProcessWizard/wizardProgress', () => ({
  saveWizardOrigin,
}));

const renderButton = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <NewProcessButton />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

const button = () => screen.queryByRole('button', { name: 'New process' });

describe('NewProcessButton', () => {
  beforeEach(() => {
    flags.clear();
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('hides when neither create flag is on', () => {
    renderButton();

    expect(button()).toBeNull();
  });

  it('opens the wizard for new_process_admin_enabled and remembers where from', async () => {
    flags.set('create_decision_process', true);
    flags.set('new_process_admin_enabled', true);

    renderButton();
    await userEvent.click(screen.getByTestId('create-decision-process-wizard'));

    expect(saveWizardOrigin).toHaveBeenCalledWith('/org/acme');
    expect(push).toHaveBeenCalledWith('/en/decisions/new');
    expect(createFromTemplate).not.toHaveBeenCalled();
  });

  it('falls back to the template flow without the new process admin', async () => {
    flags.set('create_decision_process', true);
    ensureTemplates.mockResolvedValue({
      processes: [{ id: 'template-1', name: 'Grant' }],
    });
    createFromTemplate.mockResolvedValue({ slug: 'new-grant' });

    renderButton();
    await userEvent.click(screen.getByTestId('create-decision-process'));

    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith('/en/decisions/new-grant/edit'),
    );
    expect(saveWizardOrigin).not.toHaveBeenCalled();
  });
});
