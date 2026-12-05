import { logger } from '@op/logging';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { db } from '.';
import {
  authUsers,
  processInstances,
  profileUsers,
  profiles,
  proposals,
  users,
} from './schema';

/**
 * Carries the old global anonymity choice into per-process membership rows.
 *
 * For every account that is still anonymous at the auth level, each process it
 * submitted a proposal to gets a role-free membership row on the process
 * instance's profile, with is_anonymous = true and the account profile's
 * current pseudonym as the row's name. The row's email stays NULL so member
 * listings cannot resolve the row to the account.
 *
 * This script never destroys data: a membership row that already carries an
 * email snapshot is reported and left untouched, because flipping it anonymous
 * would require wiping that snapshot. Decide those rows by hand.
 *
 * Usage: pnpm w:db backfill:per-process-anonymity -- [--dry-run] [--instance=<id>]
 */

interface Options {
  dryRun: boolean;
  instanceIds: string[];
}

interface InstanceReport {
  instanceId: string;
  name: string | null;
  inserted: number;
  flipped: number;
  skippedWithEmail: string[];
}

const parseOptions = (argv: string[]): Options => ({
  dryRun: argv.includes('--dry-run'),
  instanceIds: argv
    .filter((arg) => arg.startsWith('--instance='))
    .map((arg) => arg.slice('--instance='.length)),
});

// auth.users and public.users share the bare name "users", which drizzle
// refuses in one query; the alias keeps them apart.
const anonAuthUsers = alias(authUsers, 'anon_auth_users');

/** Instances with a profile that an auth-anonymous account proposed to. */
const listTargets = ({ instanceIds }: Options) =>
  db
    .selectDistinct({
      id: processInstances.id,
      name: processInstances.name,
      profileId: processInstances.profileId,
    })
    .from(proposals)
    .innerJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .innerJoin(profiles, eq(profiles.id, proposals.submittedByProfileId))
    .innerJoin(users, eq(users.profileId, profiles.id))
    .innerJoin(anonAuthUsers, eq(anonAuthUsers.id, users.authUserId))
    .where(
      and(
        eq(anonAuthUsers.isAnonymous, true),
        isNotNull(processInstances.profileId),
        ...(instanceIds.length > 0
          ? [inArray(processInstances.id, instanceIds)]
          : []),
      ),
    );

const backfillInstance = (
  instanceId: string,
  processProfileId: string,
  dryRun: boolean,
): Promise<Pick<InstanceReport, 'inserted' | 'flipped' | 'skippedWithEmail'>> =>
  db.transaction(async (tx) => {
    // Pseudonym minting serializes on the instance row, so holding its lock
    // keeps a concurrent mint from reading the member rows mid-backfill.
    const [instance] = await tx
      .select({ id: processInstances.id })
      .from(processInstances)
      .where(eq(processInstances.id, instanceId))
      .for('update');

    if (!instance) {
      throw new Error(`Instance ${instanceId} disappeared mid-run`);
    }

    // The anonymous authors of this instance's proposals, with the pseudonym
    // their individual profile currently carries.
    const authors = await tx
      .selectDistinct({
        authUserId: users.authUserId,
        pseudonym: profiles.name,
      })
      .from(proposals)
      .innerJoin(profiles, eq(profiles.id, proposals.submittedByProfileId))
      .innerJoin(users, eq(users.profileId, profiles.id))
      .innerJoin(anonAuthUsers, eq(anonAuthUsers.id, users.authUserId))
      .where(
        and(
          eq(proposals.processInstanceId, instanceId),
          eq(anonAuthUsers.isAnonymous, true),
        ),
      );

    const existingRows =
      authors.length > 0
        ? await tx
            .select({
              id: profileUsers.id,
              authUserId: profileUsers.authUserId,
              email: profileUsers.email,
              isAnonymous: profileUsers.isAnonymous,
            })
            .from(profileUsers)
            .where(
              and(
                eq(profileUsers.profileId, processProfileId),
                inArray(
                  profileUsers.authUserId,
                  authors.map((author) => author.authUserId),
                ),
              ),
            )
        : [];
    const rowsByAuthUserId = new Map<string, typeof existingRows>();
    for (const row of existingRows) {
      const rows = rowsByAuthUserId.get(row.authUserId);
      if (rows) {
        rows.push(row);
      } else {
        rowsByAuthUserId.set(row.authUserId, [row]);
      }
    }

    const toInsert = authors.filter(
      (author) => !rowsByAuthUserId.has(author.authUserId),
    );
    // An account can hold several rows on the profile, and the whole pair
    // flips together — one named sibling left behind would leak the identity.
    // So a pair flips only when none of its rows carries an email snapshot.
    const toFlip = authors.filter((author) => {
      const rows = rowsByAuthUserId.get(author.authUserId);
      return (
        rows !== undefined &&
        rows.some((row) => !row.isAnonymous) &&
        rows.every((row) => row.email === null)
      );
    });
    // Never wipe an email snapshot: report these pairs instead of touching
    // them, even when a sibling row of the same pair is email-free.
    const skippedWithEmail = authors
      .filter((author) => {
        const rows = rowsByAuthUserId.get(author.authUserId);
        return (
          rows !== undefined &&
          rows.some((row) => !row.isAnonymous) &&
          rows.some((row) => row.email !== null)
        );
      })
      .map((author) => author.authUserId);

    const report = {
      inserted: toInsert.length,
      flipped: toFlip.length,
      skippedWithEmail,
    };

    if (dryRun) {
      return report;
    }

    if (toInsert.length > 0) {
      await tx.insert(profileUsers).values(
        toInsert.map((author) => ({
          authUserId: author.authUserId,
          profileId: processProfileId,
          name: author.pseudonym,
          isAnonymous: true,
        })),
      );
    }

    for (const author of toFlip) {
      await tx
        .update(profileUsers)
        .set({ isAnonymous: true, name: author.pseudonym })
        .where(
          and(
            eq(profileUsers.profileId, processProfileId),
            eq(profileUsers.authUserId, author.authUserId),
          ),
        );
    }

    return report;
  });

const run = async (options: Options): Promise<InstanceReport[]> => {
  const targets = await listTargets(options);
  const reports: InstanceReport[] = [];
  for (const target of targets) {
    if (target.profileId === null) {
      continue;
    }
    reports.push({
      instanceId: target.id,
      name: target.name,
      ...(await backfillInstance(target.id, target.profileId, options.dryRun)),
    });
  }
  return reports;
};

const options = parseOptions(process.argv.slice(2));
const mode = options.dryRun ? 'dry run' : 'write';

const say = (line: string) => process.stdout.write(`${line}\n`);

say(`Backfill per-process anonymity (${mode})`);
logger.info('Backfill per-process anonymity started', { mode });

const reports = await run(options);

for (const report of reports) {
  say(
    `${report.instanceId}  ${report.inserted} inserted  ${report.flipped} flipped  ${report.name ?? ''}`,
  );
  if (report.skippedWithEmail.length > 0) {
    say(
      `  SKIPPED (membership row carries an email snapshot; decide by hand): auth users ${report.skippedWithEmail.join(', ')}`,
    );
  }
  logger.info('Backfill per-process anonymity instance done', {
    mode,
    instanceId: report.instanceId,
    inserted: report.inserted,
    flipped: report.flipped,
    skippedWithEmail: report.skippedWithEmail.length,
  });
}

const inserted = reports.reduce((sum, report) => sum + report.inserted, 0);
const flipped = reports.reduce((sum, report) => sum + report.flipped, 0);
const skipped = reports.reduce(
  (sum, report) => sum + report.skippedWithEmail.length,
  0,
);
say(
  `${reports.length} decisions, ${inserted} rows ${options.dryRun ? 'would be' : ''} inserted, ${flipped} flipped, ${skipped} skipped`,
);
logger.info('Backfill per-process anonymity finished', {
  mode,
  decisions: reports.length,
  inserted,
  flipped,
  skipped,
});

await logger.flush();
await db.$client.end();
