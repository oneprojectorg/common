import {
  type DbClient,
  type TransactionType,
  db as defaultDb,
} from '@op/db/client';
import { profiles } from '@op/db/schema';
import { randomUUID } from 'crypto';
import { inArray } from 'drizzle-orm';
import slugify from 'slugify';

// A slug that matches a static route segment would be shadowed by that route.
const RESERVED_SLUGS = new Set(['new']);

/**
 * Generates a unique profile slug based on a profile name.
 */
export const generateUniqueProfileSlug = async ({
  name,
  db = defaultDb,
}: {
  name: string;
  db?: DbClient;
}): Promise<string> => {
  const MAX_ATTEMPTS = 10;
  const MAX_SLUG_LENGTH = 50; // Rough good practice of max slug length

  // Generate base slug from name
  let baseSlug = slugify(name, {
    lower: true,
    strict: true,
    trim: true,
  });

  // Handle edge cases where slugify returns empty string
  if (!baseSlug || baseSlug.length === 0) {
    baseSlug = 'profile';
  }

  // Truncate if too long, leaving room for potential suffix
  if (baseSlug.length > MAX_SLUG_LENGTH - 20) {
    baseSlug = baseSlug.substring(0, MAX_SLUG_LENGTH - 20);
  }

  // Build list of all potential slugs to check
  const candidateSlugs = RESERVED_SLUGS.has(baseSlug) ? [] : [baseSlug];
  for (let i = 2; i <= MAX_ATTEMPTS + 1; i++) {
    candidateSlugs.push(`${baseSlug}-${i}`);
  }

  // Query for all existing slugs in a single database call
  const existingSlugs = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(inArray(profiles.slug, candidateSlugs));

  // Convert to Set for O(1) lookup
  const existingSlugSet = new Set(existingSlugs.map((row) => row.slug));

  // Find the first available slug
  for (const candidate of candidateSlugs) {
    if (!existingSlugSet.has(candidate)) {
      return candidate;
    }
  }

  // After MAX_ATTEMPTS, try UUID-based slugs
  // Generate multiple UUID candidates and check them all at once
  const UUID_ATTEMPTS = 5;
  const uuidCandidates: string[] = [];

  for (let i = 0; i < UUID_ATTEMPTS; i++) {
    const shortUuid = randomUUID().substring(0, 8);
    const uuidSlug = `${baseSlug}-${shortUuid}`;

    // Ensure it fits within length constraint
    if (uuidSlug.length > MAX_SLUG_LENGTH) {
      uuidCandidates.push(
        `${baseSlug.substring(0, MAX_SLUG_LENGTH - 9)}-${shortUuid}`,
      );
    } else {
      uuidCandidates.push(uuidSlug);
    }
  }

  // Query for UUID-based candidates
  const existingUuidSlugs = await db
    .select({ slug: profiles.slug })
    .from(profiles)
    .where(inArray(profiles.slug, uuidCandidates));

  const existingUuidSlugSet = new Set(existingUuidSlugs.map((row) => row.slug));

  // Return the first available UUID-based slug
  for (const candidate of uuidCandidates) {
    if (!existingUuidSlugSet.has(candidate)) {
      return candidate;
    }
  }

  // Extremely unlikely: all UUID attempts are taken, generate one more as final fallback
  const finalUuid = randomUUID().substring(0, 8);
  const finalSlug = `${baseSlug}-${finalUuid}`;

  if (finalSlug.length > MAX_SLUG_LENGTH) {
    return `${baseSlug.substring(0, MAX_SLUG_LENGTH - 9)}-${finalUuid}`;
  }

  return finalSlug;
};

// How many slugs a writer tries before giving up. Every retry regenerates
// against the rows the race's winner has committed by then, so one retry
// normally suffices; the bound only guards against a pathological storm.
const SLUG_WRITE_ATTEMPTS = 3;

const isProfileSlugCollision = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  'code' in value &&
  value.code === '23505' &&
  'constraint_name' in value &&
  value.constraint_name === 'profiles_slug_unique';

// The driver's error usually arrives wrapped (DrizzleQueryError.cause), so
// check the error itself and one level of cause.
const isProfileSlugCollisionError = (error: unknown): boolean =>
  isProfileSlugCollision(error) ||
  (error instanceof Error && isProfileSlugCollision(error.cause));

/**
 * Generates a unique profile slug for `name` and runs `write` with it,
 * retrying with a freshly generated slug when the write loses the race on
 * `profiles_slug_unique`.
 *
 * `generateUniqueProfileSlug` checks existing rows before returning, but two
 * concurrent writers deriving a slug from the same name pass that check
 * together and one insert fails with Postgres error 23505. Every profile
 * write that stores a generated slug goes through this wrapper so the loser
 * retries instead of failing.
 *
 * Each attempt runs `write` in its own transaction on `db`. When `db` is
 * already a transaction that nests as a savepoint, so a lost race rolls back
 * only the attempt and the caller's transaction stays usable.
 */
export const withUniqueProfileSlug = async <T>({
  name,
  db = defaultDb,
  write,
}: {
  name: string;
  db?: DbClient;
  write: (args: { slug: string; tx: TransactionType }) => Promise<T>;
}): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    const slug = await generateUniqueProfileSlug({ name, db });
    try {
      return await db.transaction(async (tx) => write({ slug, tx }));
    } catch (error) {
      if (
        attempt >= SLUG_WRITE_ATTEMPTS ||
        !isProfileSlugCollisionError(error)
      ) {
        throw error;
      }
    }
  }
};
