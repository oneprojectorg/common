import { describe, expect, it } from 'vitest';

import { getDayGroup, groupByDay } from './groupByDay';

const now = new Date(2026, 11, 15, 9, 30);

describe('getDayGroup', () => {
  it('labels the current calendar day today', () => {
    expect(getDayGroup(new Date(2026, 11, 15, 0, 5), now)).toEqual({
      kind: 'today',
    });
  });

  it('labels the previous calendar day yesterday, even under 24 hours ago', () => {
    expect(getDayGroup(new Date(2026, 11, 14, 23, 50), now)).toEqual({
      kind: 'yesterday',
    });
  });

  it('labels two to six days back this week', () => {
    expect(getDayGroup(new Date(2026, 11, 13, 12), now)).toEqual({
      kind: 'thisWeek',
    });
    expect(getDayGroup(new Date(2026, 11, 9, 12), now)).toEqual({
      kind: 'thisWeek',
    });
  });

  it('labels a week or more back with its month and year', () => {
    expect(getDayGroup(new Date(2026, 11, 8, 12), now)).toEqual({
      kind: 'month',
      year: 2026,
      month: 11,
    });
    expect(getDayGroup(new Date(2025, 9, 2), now)).toEqual({
      kind: 'month',
      year: 2025,
      month: 9,
    });
  });

  it('labels a timestamp ahead of the clock today', () => {
    expect(getDayGroup(new Date(2026, 11, 15, 10), now)).toEqual({
      kind: 'today',
    });
  });
});

describe('groupByDay', () => {
  const at = (date: Date) => ({ date });

  it('keeps the given order and joins consecutive rows with one label', () => {
    const items = [
      at(new Date(2026, 11, 15, 9)),
      at(new Date(2026, 11, 15, 1)),
      at(new Date(2026, 11, 14, 8)),
      at(new Date(2026, 10, 20)),
      at(new Date(2026, 10, 2)),
      at(new Date(2026, 9, 31)),
    ];

    const groups = groupByDay(items, (item) => item.date, now);

    expect(groups.map((group) => [group.label, group.items])).toEqual([
      [{ kind: 'today' }, items.slice(0, 2)],
      [{ kind: 'yesterday' }, items.slice(2, 3)],
      [{ kind: 'month', year: 2026, month: 10 }, items.slice(3, 5)],
      [{ kind: 'month', year: 2026, month: 9 }, items.slice(5)],
    ]);
  });

  it('starts a new group when a label comes back after another', () => {
    const items = [
      at(new Date(2026, 11, 15, 9)),
      at(new Date(2026, 11, 14, 9)),
      at(new Date(2026, 11, 15, 8)),
    ];

    const groups = groupByDay(items, (item) => item.date, now);

    expect(groups.map((group) => group.items.length)).toEqual([1, 1, 1]);
    expect(new Set(groups.map((group) => group.key)).size).toBe(3);
  });

  it('returns no groups for no rows', () => {
    expect(groupByDay([], () => now, now)).toEqual([]);
  });
});
