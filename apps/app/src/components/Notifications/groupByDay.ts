export type DayGroupLabel =
  | { kind: 'today' }
  | { kind: 'yesterday' }
  | { kind: 'thisWeek' }
  | { kind: 'month'; year: number; month: number };

export type DayGroup<T> = {
  key: string;
  label: DayGroupLabel;
  items: T[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_DAYS = 7;

export const getDayGroup = (date: Date, now: Date): DayGroupLabel => {
  const daysAgo = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) / DAY_MS,
  );

  if (daysAgo <= 0) {
    return { kind: 'today' };
  }
  if (daysAgo === 1) {
    return { kind: 'yesterday' };
  }
  if (daysAgo < WEEK_DAYS) {
    return { kind: 'thisWeek' };
  }
  return { kind: 'month', year: date.getFullYear(), month: date.getMonth() };
};

export const groupByDay = <T>(
  items: T[],
  getDate: (item: T) => Date,
  now: Date,
): DayGroup<T>[] => {
  const groups: DayGroup<T>[] = [];

  for (const item of items) {
    const label = getDayGroup(getDate(item), now);
    const labelKey = getLabelKey(label);
    const last = groups.at(-1);

    if (last && getLabelKey(last.label) === labelKey) {
      last.items.push(item);
    } else {
      groups.push({
        key: `${labelKey}-${groups.length}`,
        label,
        items: [item],
      });
    }
  }

  return groups;
};

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

const getLabelKey = (label: DayGroupLabel) =>
  label.kind === 'month' ? `month-${label.year}-${label.month}` : label.kind;
