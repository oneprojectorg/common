import { db } from '@op/db/client';
import { logger } from '@op/logging';

import {
  type PhaseInviteBackfillReport,
  backfillInstancePhaseInvites,
  listPhaseInviteBackfillInstances,
} from './src/services/decision/backfillPhaseInvites';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const instanceIds = argv
  .filter((arg) => arg.startsWith('--instance='))
  .map((arg) => arg.slice('--instance='.length));
const unknownArgs = argv.filter(
  (arg) => arg !== '--dry-run' && !/^--instance=.+$/.test(arg),
);
if (unknownArgs.length > 0) {
  process.stderr.write(
    `Unknown arguments: ${unknownArgs.join(' ')}\nUsage: backfill-phase-invites [--dry-run] [--instance=<id> ...]\n`,
  );
  process.exit(1);
}
const mode = dryRun ? 'dry run' : 'write';

const say = (line: string) => process.stdout.write(`${line}\n`);

const main = async () => {
  say(`Backfill phase invites (${mode})`);
  logger.info('Backfill phase invites started', { mode });

  const reports: PhaseInviteBackfillReport[] = [];
  for (const instance of await listPhaseInviteBackfillInstances(instanceIds)) {
    const report = await backfillInstancePhaseInvites({
      instanceId: instance.id,
      dryRun,
    });
    reports.push(report);
    say(
      `${report.instanceId}  ${report.members} members  ${report.admins} admins  ${report.invitesAdded} invites  ${report.viewOnlyInvites} view-only  ${report.skipped} skipped  ${report.name ?? ''}`,
    );
  }

  const sum = (key: 'invitesAdded' | 'viewOnlyInvites' | 'skipped') =>
    reports.reduce((total, report) => total + report[key], 0);
  const totals = {
    decisions: reports.length,
    invitesAdded: sum('invitesAdded'),
    viewOnlyInvites: sum('viewOnlyInvites'),
    skipped: sum('skipped'),
  };
  say(
    `${totals.decisions} decisions: ${totals.invitesAdded} invites and ${totals.viewOnlyInvites} view-only invites ${dryRun ? 'would be added' : 'added'}, ${totals.skipped} skipped`,
  );
  logger.info('Backfill phase invites finished', { mode, ...totals });
};

main()
  .catch((error: unknown) => {
    logger.error('Backfill phase invites failed', { mode, error });
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await logger.flush();
    await db.$client.end();
    process.exit();
  });
