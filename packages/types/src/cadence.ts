import { z } from 'zod';

/**
 * How often something recurs: every `months` months after the last time, or
 * on a list of dates. Dates are `YYYY-MM-DD` days with no time zone. Shared
 * because `@op/db` types a stored cadence with it and cannot depend on
 * `@op/common`.
 */

/** How many dates a list cadence can hold. */
export const CADENCE_DATES_MAX_COUNT = 24;

/** The longest interval a cadence can have, in months. */
export const CADENCE_MONTHS_MAX = 12;

export const cadenceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('interval'),
    months: z.number().int().min(1).max(CADENCE_MONTHS_MAX),
  }),
  z.object({
    kind: z.literal('dates'),
    dates: z.array(z.iso.date()).max(CADENCE_DATES_MAX_COUNT),
  }),
]);

export type Cadence = z.infer<typeof cadenceSchema>;
