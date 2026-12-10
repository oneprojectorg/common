// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

const ZONES = ['America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati'];
const JANUARY_OFFSET_MINUTES: Record<string, number> = {
  'America/Los_Angeles': 480,
  'Asia/Tokyo': -540,
  'Pacific/Kiritimati': -840,
};

afterEach(() => {
  cleanup();
  saveChanges.mockClear();
  vi.unstubAllEnvs();
});

describe('PhaseDetailPage dates', () => {
  it.each(ZONES)('shows the saved UTC days, in %s', (zone) => {
    setZone(zone);
    renderPage();

    expect(dateInput('Start date').value).toBe('03/04/2026');
    expect(dateInput('End date').value).toBe('03/12/2026');
  });

  it.each(ZONES)(
    'saves a typed start as the start of that UTC day, in %s',
    (zone) => {
      setZone(zone);
      renderPage();

      fireEvent.change(dateInput('Start date'), {
        target: { value: '03/05/2026' },
      });

      expect(lastSavedPhase()).toMatchObject({
        startDate: '2026-03-05T00:00:00.000Z',
        endDate: '2026-03-12T23:59:59.999Z',
      });
      expect(dateInput('Start date').value).toBe('03/05/2026');
    },
  );

  it.each(ZONES)(
    'saves a picked end as the last instant of that UTC day, in %s',
    (zone) => {
      setZone(zone);
      renderPage();

      fireEvent.click(calendarButton('End date'));
      fireEvent.click(day('2026-03-20'));

      expect(lastSavedPhase()).toMatchObject({
        startDate: '2026-03-04T00:00:00.000Z',
        endDate: '2026-03-20T23:59:59.999Z',
      });
      expect(dateInput('End date').value).toBe('03/20/2026');
    },
  );

  it.each(ZONES)('accepts an end on the start day, in %s', (zone) => {
    setZone(zone);
    renderPage();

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

  it.each(ZONES)('flags an end before the start day, in %s', (zone) => {
    setZone(zone);
    renderPage();

    fireEvent.change(dateInput('End date'), {
      target: { value: '03/03/2026' },
    });

    expect(
      screen.getByText(en.decisions.processBuilder.phaseEndDateOrderError),
    ).toBeTruthy();
  });
});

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

function setZone(zone: string) {
  vi.stubEnv('TZ', zone);
  expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(
    JANUARY_OFFSET_MINUTES[zone],
  );
}
