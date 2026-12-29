import { type DbClient, db as defaultDb } from '@op/db/client';

import { ExternalBallotUnavailableError } from '../externalBallotBatches/errors';
import { getExternalBallotRules } from '../externalBallotBatches/externalBallot';
import { resolvePhases } from '../instancePhases';

/**
 * Ballots come back only while the decision could issue them: published, in a
 * phase that allows external ballots, its selection confirmed.
 */
export async function assertExternalBallotImportAllowed(
  instance: {
    id: string;
    instanceData: unknown;
    currentStateId: string | null;
    status: string | null;
  },
  db: DbClient = defaultDb,
) {
  const rules = await getExternalBallotRules({
    instance: await resolvePhases({ instance, db }),
    db,
  });

  if (rules.blocker !== null) {
    throw new ExternalBallotUnavailableError(rules.blocker);
  }

  return rules;
}
