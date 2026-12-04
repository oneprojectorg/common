import { db } from '@op/db/client';
import { profiles } from '@op/db/schema';
import { like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { withUniqueProfileSlug } from './utils';

// The shared setup mocks this module for every other test; this file tests
// the real retry path, so it takes the real implementation back.
vi.unmock('@op/common/src/services/profile/utils');

const slugFamily = () => {
  const base = `slug-race-${randomUUID().slice(0, 8)}`;
  onTestFinished(async () => {
    await db.delete(profiles).where(like(profiles.slug, `${base}%`));
  });
  return { base, name: base };
};

const insertCompetitor = async (slug: string) => {
  await db.insert(profiles).values({ name: 'competitor', slug });
};

describe('withUniqueProfileSlug', () => {
  it('given a writer loses the slug race, when the insert hits 23505, then it retries with a fresh slug', async () => {
    const { base, name } = slugFamily();
    const attempts: string[] = [];

    const profile = await withUniqueProfileSlug({
      name,
      write: async ({ slug, tx }) => {
        attempts.push(slug);
        if (attempts.length === 1) {
          // Another creator commits the same slug after our pre-check.
          await insertCompetitor(slug);
        }
        const [row] = await tx
          .insert(profiles)
          .values({ name, slug })
          .returning();
        if (!row) {
          throw new Error('insert returned no row');
        }
        return row;
      },
    });

    expect(attempts).toEqual([base, `${base}-2`]);
    expect(profile.slug).toBe(`${base}-2`);
  });

  it('given the collision arrives wrapped an extra cause level, when the write rethrows it, then it still retries', async () => {
    const { base, name } = slugFamily();
    const attempts: string[] = [];

    const profile = await withUniqueProfileSlug({
      name,
      write: async ({ slug, tx }) => {
        attempts.push(slug);
        if (attempts.length === 1) {
          await insertCompetitor(slug);
        }
        try {
          const [row] = await tx
            .insert(profiles)
            .values({ name, slug })
            .returning();
          if (!row) {
            throw new Error('insert returned no row');
          }
          return row;
        } catch (error) {
          // A service layer that rethrows pushes the 23505 one level deeper.
          throw new Error('profile write failed', { cause: error });
        }
      },
    });

    expect(attempts).toEqual([base, `${base}-2`]);
    expect(profile.slug).toBe(`${base}-2`);
  });

  it('given a caller already inside a transaction, when one attempt loses the race, then the outer transaction survives', async () => {
    const { base, name } = slugFamily();
    let attemptCount = 0;

    await db.transaction(async (outerTx) => {
      // A row written before the lost attempt; it must survive the retry.
      await outerTx.insert(profiles).values({ name, slug: `${base}-before` });

      await withUniqueProfileSlug({
        name,
        db: outerTx,
        write: async ({ slug, tx }) => {
          attemptCount += 1;
          if (attemptCount === 1) {
            await insertCompetitor(slug);
          }
          await tx.insert(profiles).values({ name, slug });
        },
      });
    });

    expect(attemptCount).toBe(2);
    const rows = await db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(like(profiles.slug, `${base}%`));
    const slugs = rows.map((row) => row.slug).sort();
    expect(slugs).toEqual([base, `${base}-2`, `${base}-before`]);
  });

  it('given every retry loses the race, when the attempts run out, then the last collision propagates', async () => {
    const { name } = slugFamily();
    let attemptCount = 0;

    await expect(
      withUniqueProfileSlug({
        name,
        write: async ({ slug, tx }) => {
          attemptCount += 1;
          // A pathological racer that wins every regenerated slug.
          await insertCompetitor(slug);
          await tx.insert(profiles).values({ name, slug });
        },
      }),
    ).rejects.toMatchObject({ cause: { code: '23505' } });

    expect(attemptCount).toBe(3);
  });

  it('given the write fails for another reason, when the error is not a slug collision, then it does not retry', async () => {
    const { name } = slugFamily();
    let attemptCount = 0;

    await expect(
      withUniqueProfileSlug({
        name,
        write: async () => {
          attemptCount += 1;
          throw new Error('unrelated failure');
        },
      }),
    ).rejects.toThrow('unrelated failure');

    expect(attemptCount).toBe(1);
  });
});
