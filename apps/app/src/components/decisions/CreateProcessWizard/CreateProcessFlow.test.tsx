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

const { mutate, markAnnouncementSeen, replace, push, toastError, utils } =
  vi.hoisted(() => {
    const mutate = vi.fn();
    const markAnnouncementSeen = vi.fn(async () => ({ seen: true }));

    return {
      mutate,
      markAnnouncementSeen,
      replace: vi.fn(),
      push: vi.fn(),
      toastError: vi.fn(),
      // One object across renders, as the real hook returns.
      utils: {
        client: {
          decision: { createInstance: { mutate } },
          notifications: {
            markProcessAnnouncementSeen: { mutate: markAnnouncementSeen },
          },
        },
      },
    };
  });

vi.mock('@op/api/client', () => ({
  trpc: { useUtils: () => utils },
}));

vi.mock('@/utils/UserProvider', () => ({
  useMaybeUser: () => ({ authUserId: 'auth-1' }),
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
}));

const SEEN_COOKIE = 'seen-process-announcement-auth-1';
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
    vi.clearAllMocks();
  });

  afterEach(cleanup);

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
    markAnnouncementSeen.mockClear();
    sessionStorage.clear();
    document.cookie = `${SEEN_COOKIE}=; max-age=0; path=/`;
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

  it('records the visit on the account as meeting the announcement, and remembers it', async () => {
    renderEntry();

    await waitFor(() => expect(document.cookie).toContain(`${SEEN_COOKIE}=1`));
    expect(markAnnouncementSeen).toHaveBeenCalledTimes(1);
  });

  it('does not record again for an account the browser remembers', async () => {
    document.cookie = `${SEEN_COOKIE}=1; path=/`;
    renderEntry(true);

    await screen.findByText('What kind of process are you running?');
    expect(markAnnouncementSeen).not.toHaveBeenCalled();
  });

  it('does not remember a visit that failed to record, so the next one tries again', async () => {
    markAnnouncementSeen.mockRejectedValueOnce(new Error('offline'));
    renderEntry(true);

    await screen.findByText('What kind of process are you running?');
    await waitFor(() => expect(markAnnouncementSeen).toHaveBeenCalledTimes(1));
    expect(document.cookie).not.toContain(`${SEEN_COOKIE}=`);
  });
});
