import { and, db, eq, inArray } from '@op/db/client';
import {
  type ExternalBallotScan,
  decisionExternalBallotScans,
} from '@op/db/schema';

/**
 * Marks a scan the reader is starting on. Only a scan waiting for its
 * reading turns `reading`; one already read, counted or set aside is left
 * alone and gives null, so the caller skips it. Safe to repeat.
 *
 * For the reading workflow: it checks no access, so no router may call it.
 * The caller broadcasts `Channels.decisionExternalBallotScans` after it.
 */
export async function markExternalBallotScanReading({
  scanId,
}: {
  scanId: string;
}): Promise<ExternalBallotScan | null> {
  const [updated] = await db
    .update(decisionExternalBallotScans)
    .set({ status: 'reading' })
    .where(
      and(
        eq(decisionExternalBallotScans.id, scanId),
        inArray(decisionExternalBallotScans.status, ['pending', 'reading']),
      ),
    )
    .returning();

  return updated ?? null;
}
