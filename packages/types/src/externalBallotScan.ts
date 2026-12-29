import { z } from 'zod';

/**
 * What the reader found on one scan of a printed ballot sheet. Shared because
 * `@op/db` types the stored reading with it and the reader, `@op/common` and
 * the app all produce or show it.
 */
export const externalBallotReadingSchema = z.object({
  /** Bumped when the shape changes, so old readings stay readable. */
  version: z.literal(1),
  /** Degrees the image was turned to read it upright. */
  orientation: z.union([z.literal(0), z.literal(180)]),
  qr: z.object({
    decoded: z.boolean(),
    /** The decoded link; null when no code was decoded. */
    url: z.string().nullable(),
    /** Whether the link is this decision's; null when no code was decoded. */
    matchesDecision: z.boolean().nullable(),
  }),
  sheetNumber: z.object({
    /** Null when any digit could not be read. */
    value: z.int().nullable(),
    /** One entry per printed digit cell, left to right. */
    digits: z.array(
      z.object({
        value: z.int().min(0).max(9).nullable(),
        /** 0 to 1. */
        confidence: z.number(),
      }),
    ),
  }),
  /** The perspective correction from the four corner marks. */
  homography: z.object({
    found: z.boolean(),
    /** 0 to 1. */
    quality: z.number(),
  }),
  /** One entry per fill circle of the sheet's layout. */
  marks: z.array(
    z.object({
      proposalId: z.uuid(),
      rowIndex: z.int().nonnegative(),
      rankIndex: z.int().nonnegative(),
      /** Share of dark pixels inside the circle, 0 to 1. */
      fillRatio: z.number(),
      state: z.enum(['filled', 'empty', 'ambiguous']),
    }),
  ),
  /** Problems the reader or the ballot rules found, as stable codes. */
  issues: z.array(z.string()),
});

export type ExternalBallotReading = z.infer<typeof externalBallotReadingSchema>;

/**
 * What an admin changed on a scan before counting it. A key that is absent
 * means the reading stands for that field.
 */
export const externalBallotReviewSchema = z.object({
  sheetNumber: z.int().positive().optional(),
  /** Null clears the category. */
  taxonomyTermId: z.uuid().nullable().optional(),
  /** The admin's choices; `rank` is null on an unranked ballot. */
  choices: z
    .array(
      z.object({
        proposalId: z.uuid(),
        rank: z.int().positive().nullable(),
      }),
    )
    .optional(),
});

export type ExternalBallotReview = z.infer<typeof externalBallotReviewSchema>;
