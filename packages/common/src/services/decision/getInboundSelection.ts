import { type DbClient, db as defaultDb } from '@op/db/client';
import { logger } from '@op/logging';
import { z } from 'zod';

import {
  type SelectionCount,
  selectionCountSchema,
} from './schemas/selectionCount';

/** What the selection pipeline stored for one proposal it selected. */
export interface SelectionOutcome {
  /** 1-based place in the pipeline's order, counting proposals it skipped. */
  position: number | null;
  rankPoints: number | null;
}

export interface InboundSelection {
  /** False while the transition is held for an admin's approval. */
  isConfirmed: boolean;
  /** Keyed by proposal id; an admin's own attachment has null fields. */
  outcomes: Map<string, SelectionOutcome>;
  /** Every proposal the pipeline's budget walked, in its order. */
  count: SelectionCount | undefined;
}

/**
 * The proposals attached to the latest transition into `phaseId`, with what
 * the pipeline computed for each. Unlike `getAttachedPhaseProposals`, this
 * reads a held transition too.
 */
export async function getInboundSelection({
  processInstanceId,
  phaseId,
  db = defaultDb,
}: {
  processInstanceId: string;
  phaseId: string | null;
  db?: DbClient;
}): Promise<InboundSelection | undefined> {
  if (!phaseId) {
    return undefined;
  }
  const inbound = await db.query.stateTransitionHistory.findFirst({
    where: { processInstanceId, toStateId: phaseId },
    orderBy: { transitionedAt: 'desc' },
    columns: { selectionConfirmedAt: true, transitionData: true },
    with: {
      transitionProposals: { columns: { proposalId: true, metadata: true } },
    },
  });
  if (!inbound) {
    return undefined;
  }

  const stored = storedCountSchema.safeParse(inbound.transitionData);
  if (!stored.success && hasStoredCount(inbound.transitionData)) {
    logger.warn('Stored selection count does not match its schema', {
      processInstanceId,
      phaseId,
    });
  }

  return {
    isConfirmed: inbound.selectionConfirmedAt !== null,
    count: stored.success ? stored.data.selectionCount : undefined,
    outcomes: new Map(
      inbound.transitionProposals.map((row) => [
        row.proposalId,
        {
          position: readNumber(row.metadata?.position),
          rankPoints: readNumber(row.metadata?.rankPoints),
        },
      ]),
    ),
  };
}

const storedCountSchema = z.object({ selectionCount: selectionCountSchema });

const hasStoredCount = (transitionData: unknown): boolean =>
  typeof transitionData === 'object' &&
  transitionData !== null &&
  'selectionCount' in transitionData;

const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
