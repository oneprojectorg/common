// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppCalendarLocaleProvider } from '@/lib/i18n/AppCalendarLocaleProvider';
import en from '@/lib/i18n/dictionaries/en.json';

import { PhaseDetailPage } from './PhaseDetailPage';

const { saveChanges, instance } = vi.hoisted(() => ({
  saveChanges: vi.fn(),
  instance: {
    instanceData: {
      phases: [
        {
          phaseId: 'review',
          name: 'Review',
          rules: {},
          startDate: '2026-03-04T00:00:00.000Z',
          endDate: '2026-03-12T23:59:59.999Z',
        },
      ],
    },
  },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: {
      getInstance: { useSuspenseQuery: () => [instance] },
    },
    useUtils: () => ({ decision: { getInstance: { setData: vi.fn() } } }),
  },
}));
vi.mock('nuqs', () => ({ useQueryState: () => ['phase-review'] }));
vi.mock('posthog-js/react', () => ({
  usePostHog: () => ({ capture: vi.fn() }),
}));
vi.mock('../../ProcessBuilderAutosaveContext', () => ({
  useProcessBuilderAutosave: () => ({
    saveChanges,
    autosaveStatus: { status: 'idle' },
  }),
}));
vi.mock('@/components/RichTextEditor/RichTextEditorWithToolbar', () => ({
  RichTextEditorWithToolbar: () => null,
}));

const ZONES = [
  { zone: 'America/Los_Angeles', offsetMinutes: 480 },
  { zone: 'Asia/Tokyo', offsetMinutes: -540 },
  { zone: 'Pacific/Kiritimati', offsetMinutes: -840 },
];

afterEach(() => {
  cleanup();
  saveChanges.mockClear();
  vi.unstubAllEnvs();
});

describe.each(ZONES)(
  'PhaseDetailPage dates in $zone',
  ({ zone, offsetMinutes }) => {
    beforeEach(() => {
      vi.stubEnv('TZ', zone);
      expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(offsetMinutes);
      renderPage();
    });

    it('shows the saved UTC days', () => {
      expect(dateInput('Start date').value).toBe('03/04/2026');
      expect(dateInput('End date').value).toBe('03/12/2026');
    });

    it('saves a typed start as the start of that UTC day', () => {
      fireEvent.change(dateInput('Start date'), {
        target: { value: '03/05/2026' },
      });

      expect(lastSavedPhase()).toMatchObject({
        startDate: '2026-03-05T00:00:00.000Z',
        endDate: '2026-03-12T23:59:59.999Z',
      });
      expect(dateInput('Start date').value).toBe('03/05/2026');
    });

    it('saves a picked end as the last instant of that UTC day', () => {
      fireEvent.click(calendarButton('End date'));
      fireEvent.click(day('2026-03-20'));

      expect(lastSavedPhase()).toMatchObject({
        startDate: '2026-03-04T00:00:00.000Z',
        endDate: '2026-03-20T23:59:59.999Z',
      });
      expect(dateInput('End date').value).toBe('03/20/2026');
    });

    it('accepts an end on the start day', () => {
      fireEvent.change(dateInput('End date'), {
        target: { value: '03/04/2026' },
      });

      expect(lastSavedPhase()).toMatchObject({
        endDate: '2026-03-04T23:59:59.999Z',
      });
      expect(
        screen.queryByText(en.decisions.processBuilder.phaseEndDateOrderError),
      ).toBeNull();
    });

    it('still flags an end before the start day', () => {
      fireEvent.change(dateInput('End date'), {
        target: { value: '03/03/2026' },
      });

      expect(
        screen.getByText(en.decisions.processBuilder.phaseEndDateOrderError),
      ).toBeTruthy();
    });
  },
);

function renderPage() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AppCalendarLocaleProvider locale="en">
        <PhaseDetailPage
          instanceId="instance-1"
          decisionProfileId="profile-1"
          decisionName="Community fund"
        />
      </AppCalendarLocaleProvider>
    </NextIntlClientProvider>,
  );
}

function dateInput(label: string): HTMLInputElement {
  const input = screen.getByLabelText(new RegExp(`^${label}`));
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`No input labelled ${label}`);
  }
  return input;
}

function calendarButton(label: string): HTMLElement {
  const picker = dateInput(label).closest('[data-slot=date-picker]');
  if (!(picker instanceof HTMLElement)) {
    throw new Error(`No date picker labelled ${label}`);
  }
  return within(picker).getByRole('button', { name: 'Open calendar' });
}

function day(date: string): HTMLElement {
  const button = document.querySelector(`[data-day="${date}"] button`);
  if (!(button instanceof HTMLElement)) {
    throw new Error(`No calendar day ${date}`);
  }
  return button;
}

function lastSavedPhase(): unknown {
  const call = saveChanges.mock.lastCall;
  return call?.[0]?.phases?.[0];
}
