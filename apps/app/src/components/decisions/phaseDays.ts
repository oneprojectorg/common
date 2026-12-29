/** Stored days are whole UTC days; noon local keeps the calendar on the same day in every time zone. */
export function toCalendarDay(stored: string | undefined): Date | undefined {
  if (!stored) {
    return undefined;
  }
  const date = new Date(stored);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    12,
  );
}

/** A window starts at the first instant of its first day and ends at the last instant of its last day, both UTC. */
export function toStoredStart(day: Date): string {
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()),
  ).toISOString();
}

export function toStoredEnd(day: Date): string {
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 23, 59, 59, 999),
  ).toISOString();
}

export function isBeforeEndDate(now: Date, endDate: string): boolean {
  const end = new Date(endDate);
  return !Number.isNaN(end.getTime()) && now <= end;
}
