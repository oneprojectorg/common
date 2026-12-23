// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { PhasesSectionContent } from './PhasesSectionContent';

const { instance } = vi.hoisted(() => ({
  instance: {
    instanceData: {
      phases: [
        {
          phaseId: 'review',
          name: 'Review',
          headline: 'Reviewers read every proposal',
          description: 'Reviewers score the proposals',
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
  },
}));
vi.mock('nuqs', () => ({ useQueryState: () => [null, vi.fn()] }));
vi.mock('../../ProcessBuilderAutosaveContext', () => ({
  useProcessBuilderAutosave: () => ({
    saveChanges: vi.fn(),
    autosaveStatus: { status: 'idle' },
  }),
}));

const ZONES = [
  { zone: 'America/Los_Angeles', offsetMinutes: 480 },
  { zone: 'Asia/Tokyo', offsetMinutes: -540 },
  { zone: 'Pacific/Kiritimati', offsetMinutes: -840 },
];

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe.each(ZONES)(
  'PhasesSectionContent dates in $zone',
  ({ zone, offsetMinutes }) => {
    beforeEach(() => {
      vi.stubEnv('TZ', zone);
      expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(offsetMinutes);
    });

    it('shows a phase’s range in the UTC days it was saved as', () => {
      render(
        <NextIntlClientProvider locale="en" messages={en}>
          <PhasesSectionContent
            instanceId="instance-1"
            decisionProfileId="profile-1"
            decisionName="Community fund"
          />
        </NextIntlClientProvider>,
      );

      expect(screen.getByText(/^Mar 4\s*–\s*12$/)).toBeTruthy();
    });
  },
);
