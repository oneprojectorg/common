/**
 * Whether the process's first phase has begun.
 *
 * A phase starts at the first instant of its first UTC day (see `phaseDays.ts`).
 * The server advances phases by comparing that instant directly against `now`
 * (see `transitionMonitor.ts`: `lte(scheduledDate, new Date().toISOString())`),
 * so we mirror that here with a plain absolute-instant `>=` — no local-timezone
 * reinterpretation.
 *
 * A missing or unparseable start date counts as started, so CTAs/toggles stay
 * visible by default rather than being hidden by bad data.
 */
export function hasFirstPhaseStarted(
  phases: { startDate?: string }[] | undefined,
): boolean {
  const start = phases?.[0]?.startDate;
  if (!start) {
    return true;
  }
  const parsed = new Date(start);
  if (Number.isNaN(parsed.getTime())) {
    return true;
  }
  return new Date() >= parsed;
}
