import { describe, expect, it } from 'vitest';

import {
  getFirstSentence,
  resolveProjectStatusHistory,
  resolveProjectUpdateDueOn,
  toStoredUpdateCadence,
} from './utils';

describe('getFirstSentence', () => {
  it('keeps the text up to the first sentence end', () => {
    expect(getFirstSentence('  Waiting for the permit. It comes in May.')).toBe(
      'Waiting for the permit.',
    );
    expect(getFirstSentence('Is it late? Yes.')).toBe('Is it late?');
  });

  it('keeps text with no sentence end whole', () => {
    expect(getFirstSentence('Work started on site')).toBe(
      'Work started on site',
    );
  });

  it('cuts a long sentence on a word and adds an ellipsis', () => {
    const result = getFirstSentence(`${'word '.repeat(30)}end.`);

    expect(result).toBe(`${'word '.repeat(21).trimEnd()}…`);
    expect(result?.length).toBeLessThanOrEqual(110);
  });

  it('returns null for empty text', () => {
    expect(getFirstSentence('   ')).toBeNull();
  });
});

const statusRow = ({
  status,
  day,
  note = null,
}: {
  status: string;
  day: number;
  note?: string | null;
}) => ({
  status,
  createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
  postId: note ? `post-${day}` : null,
  postContent: note,
});

describe('resolveProjectStatusHistory', () => {
  it('keeps the date and the reason of the status after an archive is restored', () => {
    expect(
      resolveProjectStatusHistory([
        statusRow({
          status: 'in_progress',
          day: 21,
          note: 'Work has started. Volunteers met.',
        }),
        statusRow({ status: 'archived', day: 24, note: 'The site closed.' }),
        statusRow({ status: 'in_progress', day: 26 }),
      ]),
    ).toEqual({
      phase: 'in_progress',
      phaseSetAt: '2026-12-21T10:00:00.000Z',
      previousPhase: null,
      phaseReachedDates: { in_progress: '2026-12-21T10:00:00.000Z' },
      statusReason: 'Work has started.',
    });
  });

  it('reads the archive as the latest status while the project is archived', () => {
    expect(
      resolveProjectStatusHistory([
        statusRow({
          status: 'on_hold',
          day: 20,
          note: 'Waiting for the permit.',
        }),
        statusRow({ status: 'archived', day: 22, note: 'The site closed.' }),
      ]),
    ).toMatchObject({ phase: null, statusReason: 'The site closed.' });
  });

  it('keeps a hold and its reason across an archive and a restore', () => {
    expect(
      resolveProjectStatusHistory([
        statusRow({ status: 'in_progress', day: 18 }),
        statusRow({
          status: 'on_hold',
          day: 20,
          note: 'Waiting for the permit.',
        }),
        statusRow({ status: 'archived', day: 22, note: 'The site closed.' }),
        statusRow({ status: 'on_hold', day: 23 }),
      ]),
    ).toMatchObject({
      phase: 'in_progress',
      phaseSetAt: '2026-12-18T10:00:00.000Z',
      statusReason: 'Waiting for the permit.',
    });
  });

  it('dates each phase by the last time the project reached it', () => {
    expect(
      resolveProjectStatusHistory([
        statusRow({ status: 'in_progress', day: 10 }),
        statusRow({ status: 'dropped', day: 11, note: 'We stop.' }),
        statusRow({ status: 'in_progress', day: 12 }),
        statusRow({ status: 'complete', day: 14, note: 'Done.' }),
      ]),
    ).toEqual({
      phase: 'complete',
      phaseSetAt: '2026-12-14T10:00:00.000Z',
      previousPhase: 'in_progress',
      phaseReachedDates: {
        in_progress: '2026-12-12T10:00:00.000Z',
        complete: '2026-12-14T10:00:00.000Z',
      },
      statusReason: 'Done.',
    });
  });

  it('reads no phase and no reason for a project with no status row', () => {
    expect(resolveProjectStatusHistory([])).toEqual({
      phase: null,
      phaseSetAt: null,
      previousPhase: null,
      phaseReachedDates: {},
      statusReason: null,
    });
  });
});

describe('toStoredUpdateCadence', () => {
  it('keeps each date once, in order', () => {
    expect(
      toStoredUpdateCadence({
        kind: 'dates',
        dates: ['2027-03-31', '2027-01-15', '2027-03-31'],
      }),
    ).toEqual({ kind: 'dates', dates: ['2027-01-15', '2027-03-31'] });
  });

  it('keeps an interval and no set cadence as they are', () => {
    expect(toStoredUpdateCadence({ kind: 'interval', months: 3 })).toEqual({
      kind: 'interval',
      months: 3,
    });
    expect(toStoredUpdateCadence(null)).toBeNull();
  });
});

describe('resolveProjectUpdateDueOn', () => {
  it('asks one interval after the last update, or one interval after today when that date is past', () => {
    expect(
      resolveProjectUpdateDueOn({
        cadence: { kind: 'interval', months: 6 },
        lastUpdatedOn: '2027-01-10',
        today: '2027-05-10',
      }),
    ).toBe('2027-07-10');
    expect(
      resolveProjectUpdateDueOn({
        cadence: { kind: 'interval', months: 1 },
        lastUpdatedOn: '2027-01-10',
        today: '2027-05-10',
      }),
    ).toBe('2027-06-10');
  });

  it('asks for the first listed date after the last update, or the first after today when that date is past', () => {
    const cadence = {
      kind: 'dates' as const,
      dates: ['2027-02-01', '2027-05-10', '2027-08-01'],
    };

    expect(
      resolveProjectUpdateDueOn({
        cadence,
        lastUpdatedOn: '2027-01-10',
        today: '2027-02-01',
      }),
    ).toBe('2027-02-01');
    expect(
      resolveProjectUpdateDueOn({
        cadence,
        lastUpdatedOn: '2027-01-10',
        today: '2027-05-10',
      }),
    ).toBe('2027-08-01');
    expect(
      resolveProjectUpdateDueOn({
        cadence,
        lastUpdatedOn: '2027-01-10',
        today: '2027-09-01',
      }),
    ).toBeNull();
  });
});
