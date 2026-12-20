// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectStatusCard } from './ProjectStatusCard';
import { defaultPhasesFixture, statusFixture } from './projectFixture';

vi.mock('../notBuiltYet', () => ({ useNotBuiltYet: () => vi.fn() }));

const renderCard = ({
  onHold,
  archived = false,
}: {
  onHold: boolean;
  archived?: boolean;
}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <ProjectStatusCard
        phases={defaultPhasesFixture}
        phase={statusFixture('in_progress')}
        previousPhase={statusFixture('not_started')}
        phaseUpdatedAt="2026-03-02T10:00:00.000Z"
        onHold={onHold}
        statusUpdatedAt="2026-04-05T10:00:00.000Z"
        archive={
          archived
            ? {
                archivedAt: '2026-05-06T10:00:00.000Z',
                archivedBy: null,
                note: 'The site closed.',
              }
            : null
        }
        createdAt="2026-01-01T10:00:00.000Z"
        canSetCadence={false}
      />
    </NextIntlClientProvider>,
  );

const getStatusRow = () =>
  document.querySelector('[aria-live="polite"]')?.textContent ?? '';

const getCurrentStep = () => {
  const track = screen.getByRole('list', { name: 'Phases' });
  const steps = within(track).getAllByRole('listitem');
  return steps.find((step) => step.getAttribute('aria-current') === 'step');
};

describe('ProjectStatusCard', () => {
  afterEach(cleanup);

  it('shows the phase on hold from the date of the hold, and holds the track on the phase', () => {
    renderCard({ onHold: true });

    expect(getStatusRow()).toContain('In progress · On hold');
    expect(getStatusRow()).toContain('Apr 5');
    expect(getCurrentStep()?.textContent).toContain('In progress · On hold');
  });

  it('shows the phase as now when the project is not on hold', () => {
    renderCard({ onHold: false });

    expect(getStatusRow()).not.toContain('On hold');
    expect(getStatusRow()).toContain('Mar 2');
    expect(getCurrentStep()?.textContent).toContain('In progress · Now');
  });

  it('shows Archived over a hold', () => {
    renderCard({ onHold: true, archived: true });

    expect(getStatusRow()).toContain('Archived');
    expect(getStatusRow()).not.toContain('On hold');
    expect(getCurrentStep()?.textContent).toContain('Archived here');
  });
});
