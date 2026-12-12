// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { CreateProcessFlow } from './CreateProcessFlow';
import { EMPTY_ANSWERS, type WizardState } from './flow';

const { mutate, replace, push, toastError, searchParams } = vi.hoisted(() => ({
  searchParams: { current: new URLSearchParams() },
  mutate: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      client: { decision: { createInstance: { mutate } } },
    }),
  },
}));

vi.mock('@op/logging/client', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@op/sense/Toast', () => ({
  toast: { error: toastError, success: vi.fn() },
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/en/decisions/new',
  useSearchParams: () => searchParams.current,
}));

const PROGRESS_KEY = 'create-process-wizard';
const ORIGIN_KEY = 'create-process-wizard-origin';

/** A finished grant path, parked on the name screen. */
const atNameScreen: WizardState = {
  screen: 'name',
  answers: {
    ...EMPTY_ANSWERS,
    type: 'grant',
    shape: 'single',
    grantDecision: 'rubric',
  },
};

const renderAt = (saved: WizardState) => {
  sessionStorage.setItem(PROGRESS_KEY, JSON.stringify(saved));
  sessionStorage.setItem(ORIGIN_KEY, '/org/acme');

  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={en}>
        <CreateProcessFlow />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
};

const renderFlow = async () => {
  renderAt(atNameScreen);

  return screen.findByLabelText('Process name');
};

const submitButton = () =>
  screen.getByRole('button', { name: 'Set up process' });

describe('CreateProcessFlow', () => {
  beforeEach(() => {
    sessionStorage.clear();
    searchParams.current = new URLSearchParams();
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it('opens past the type question when a link picked the type', async () => {
    searchParams.current = new URLSearchParams({ type: 'pb' });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={en}>
          <CreateProcessFlow />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'What do people submit first?',
      }),
    ).not.toBeNull();
  });

  it('does not create a process while the name is empty', async () => {
    const input = await renderFlow();

    fireEvent.submit(input.closest('form') as HTMLFormElement);

    expect(screen.queryByText(/Use at least/)).not.toBeNull();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('opens the new process and forgets the wizard on success', async () => {
    mutate.mockResolvedValue({ slug: 'murals-2026' });
    const input = await renderFlow();

    await userEvent.type(input, 'Murals 2026');
    await userEvent.click(submitButton());

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith('/en/decisions/murals-2026'),
    );
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Murals 2026', type: 'grant' }),
    );
    expect(sessionStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(sessionStorage.getItem(ORIGIN_KEY)).toBeNull();
  });

  it('starts a blank process with a Submissions and a Results phase', async () => {
    mutate.mockResolvedValue({ slug: 'untitled-process' });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={en}>
          <CreateProcessFlow />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'Create blank process' }),
    );

    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({
        name: 'Untitled process',
        type: 'other',
        phases: [
          { kind: 'submissions', name: 'Submissions' },
          { kind: 'results', name: 'Results' },
        ],
      }),
    );
  });

  it('keeps the answers and says so when creation fails', async () => {
    mutate.mockRejectedValue(new Error('offline'));
    const input = await renderFlow();

    await userEvent.type(input, 'Murals 2026');
    await userEvent.click(submitButton());

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(en.shell.createDecisionError),
    );
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(PROGRESS_KEY)).toContain('Murals 2026');
  });

  it('locks the name and stops saving while the request is in flight', async () => {
    mutate.mockReturnValue(new Promise(() => {}));
    const input = await renderFlow();

    await userEvent.type(input, 'Murals 2026');
    await userEvent.click(submitButton());

    await waitFor(() => expect(mutate).toHaveBeenCalled());
    expect(input).toHaveProperty('disabled', true);

    // Bypasses the disabled attribute, so this exercises the save guard.
    fireEvent.change(input, { target: { value: 'Murals 2027' } });

    expect(sessionStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('offers Continue on a question only once an option is picked', async () => {
    renderAt({
      screen: 'grantDecision',
      answers: { ...EMPTY_ANSWERS, type: 'grant', shape: 'single' },
    });

    await screen.findByRole('heading', {
      name: en.decisions.createWizard.grantDecisionHeading,
    });
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();

    await userEvent.click(
      screen.getByText(en.decisions.createWizard.grantDecisionRubricLabel),
    );

    expect(screen.getByRole('button', { name: 'Continue' })).not.toBeNull();
  });

  it('returns to where the wizard was opened from on exit', async () => {
    await renderFlow();

    await userEvent.click(screen.getByRole('button', { name: 'Exit' }));

    expect(push).toHaveBeenCalledWith('/en/org/acme');
    expect(sessionStorage.getItem(ORIGIN_KEY)).toBeNull();
    expect(sessionStorage.getItem(PROGRESS_KEY)).toBeNull();
  });
});

describe('CreateProcessFlow entry', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  afterEach(cleanup);

  const renderEntry = (skipIntro?: boolean) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={en}>
          <CreateProcessFlow skipIntro={skipIntro} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

  it('opens on the type question when asked to skip the intro', async () => {
    renderEntry(true);

    expect(
      await screen.findByText('What kind of process are you running?'),
    ).toBeTruthy();
  });

  it('resumes saved progress over skipping the intro', async () => {
    sessionStorage.setItem(PROGRESS_KEY, JSON.stringify(atNameScreen));
    renderEntry(true);

    expect(await screen.findByLabelText('Process name')).toBeTruthy();
  });
});
