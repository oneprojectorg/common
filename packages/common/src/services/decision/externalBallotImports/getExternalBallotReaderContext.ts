import { asc, db, eq } from '@op/db/client';
import {
  type ExternalBallotBatchSnapshot,
  decisionExternalBallotBatches,
} from '@op/db/schema';

import { NotFoundError } from '../../../utils/error';
import { getLocaleDirection } from '../../translation/locales';
import { getExternalBallotDecisionUrl } from '../externalBallotBatches/externalBallotBatchAuth';

/** A printed batch, in the shape the ballot reader matches a sheet number against. */
export interface ExternalBallotReaderBatch {
  id: string;
  firstNumber: number;
  lastNumber: number;
  snapshot: ExternalBallotBatchSnapshot;
  /** The text direction the batch's sheets were printed in. */
  direction: 'ltr' | 'rtl';
}

/**
 * What the reader needs to read any sheet of the decision: every batch it
 * printed, and the URL its QR codes hold.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 */
export async function getExternalBallotReaderContext({
  processInstanceId,
}: {
  processInstanceId: string;
}): Promise<{ decisionUrl: string; batches: ExternalBallotReaderBatch[] }> {
  const [instance, batches] = await Promise.all([
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      columns: {},
      with: { profile: { columns: { slug: true } } },
    }),
    db
      .select({
        id: decisionExternalBallotBatches.id,
        firstNumber: decisionExternalBallotBatches.firstBallotNumber,
        lastNumber: decisionExternalBallotBatches.lastBallotNumber,
        snapshot: decisionExternalBallotBatches.snapshot,
        locale: decisionExternalBallotBatches.locale,
      })
      .from(decisionExternalBallotBatches)
      .where(
        eq(decisionExternalBallotBatches.processInstanceId, processInstanceId),
      )
      .orderBy(asc(decisionExternalBallotBatches.firstBallotNumber)),
  ]);

  const slug = instance?.profile?.slug;

  if (!slug) {
    throw new NotFoundError('Decision profile', processInstanceId);
  }

  return {
    decisionUrl: getExternalBallotDecisionUrl(slug),
    batches: batches.map(({ locale, ...batch }) => ({
      ...batch,
      direction: getLocaleDirection(locale),
    })),
  };
}
