import type { ProjectPhaseStatus, ProjectStatusKind } from '@op/common/client';
import { getStatusDotColorClasses } from '@op/sense/StatusDot';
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
  dropped = false,
  statusReason = null,
  phases = defaultPhasesFixture,
  phaseId = 'in_progress',
  phaseReachedDates = { in_progress: '2026-03-02T10:00:00.000Z' },
}: {
  onHold: boolean;
  archived?: boolean;
  dropped?: boolean;
  statusReason?: string | null;
  phases?: ProjectPhaseStatus[];
  phaseId?: ProjectStatusKind;
  phaseReachedDates?: Record<string, string>;
}) =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <ProjectStatusCard
        phases={phases}
        status={statusFixture(dropped ? 'dropped' : phaseId)}
        phase={statusFixture(phaseId)}
        phaseUpdatedAt={phaseReachedDates[phaseId] ?? null}
        phaseReachedDates={phaseReachedDates}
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
        statusReason={statusReason}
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

  it('dates each phase the project reached, the first one from the creation', () => {
    renderCard({
      onHold: false,
      phaseId: 'complete',
      phaseReachedDates: {
        in_progress: '2026-03-02T10:00:00.000Z',
        complete: '2026-03-09T10:00:00.000Z',
      },
    });

    expect(
      within(screen.getByRole('list', { name: 'Phases' }))
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual([
      expect.stringContaining('Jan 1'),
      expect.stringContaining('Mar 2'),
      expect.stringContaining('Mar 9'),
    ]);
  });

  it('shows Archived over a hold', () => {
    renderCard({ onHold: true, archived: true });

    expect(getStatusRow()).toContain('Archived');
    expect(getStatusRow()).not.toContain('On hold');
    expect(getCurrentStep()?.textContent).toContain('Archived here');
  });

  it('shows Dropped from the date of the drop, and stops the track on the phase it was dropped in', () => {
    renderCard({ onHold: false, dropped: true });

    expect(getStatusRow()).toContain('Dropped');
    expect(getStatusRow()).toContain('Apr 5');
    expect(getCurrentStep()?.textContent).toContain(
      'In progress · Dropped here',
    );
    expect(
      within(screen.getByRole('list', { name: 'Phases' }))
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual([
      expect.stringContaining('Not started'),
      expect.stringContaining('In progress · Dropped here'),
      'Complete',
    ]);
  });

  it('paints a done and the current phase in the color the process gave it', () => {
    const [notStarted, inProgress, complete] = defaultPhasesFixture;
    if (!notStarted || !inProgress || !complete) {
      throw new Error('The default list has three phases');
    }
    const { container } = renderCard({
      onHold: false,
      phases: [
        { ...notStarted, color: 'purple' },
        { ...inProgress, color: 'blue' },
        complete,
      ],
    });
    const marks = [
      ...container.querySelectorAll('li > span[aria-hidden] > span.size-5'),
    ];

    expect(marks[0]?.className).toContain(
      getStatusDotColorClasses({ swatch: 'purple' }).fill,
    );
    expect(marks[1]?.className).toContain(
      getStatusDotColorClasses({ swatch: 'blue' }).border,
    );
    expect(marks[2]?.className).toContain('border-input');
  });

  it('shows the first sentence of the update that set the status under it', () => {
    renderCard({ onHold: true, statusReason: 'Waiting for the permit.' });

    expect(screen.getByText('Waiting for the permit.')).toBeTruthy();
  });

  it('shows no reason line for a status set without an update', () => {
    const { container } = renderCard({ onHold: false });

    expect(container.querySelector('bdi')?.closest('p')).toBeFalsy();
  });

  it('shows the archive note instead of the reason of the phase', () => {
    renderCard({
      onHold: false,
      archived: true,
      statusReason: 'Work started.',
    });

    expect(screen.getByText('The site closed.')).toBeTruthy();
    expect(screen.queryByText('Work started.')).toBeNull();
  });
});
