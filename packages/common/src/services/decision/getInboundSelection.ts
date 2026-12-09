import { type DbClient, db as defaultDb } from '@op/db/client';
import { logger } from '@op/logging';
import { z } from 'zod';

import {
  type SelectionCount,
  selectionCountSchema,
} from './schemas/selectionCount';
import { readNumber } from './selectionPipeline/getPipelineMetadata';

/** What the selection pipeline stored for one proposal it selected. */
export interface SelectionOutcome {
  /** 1-based place in the pipeline's order, counting proposals it skipped. */
  position: number | null;
  rankPoints: number | null;
}

export interface InboundSelection {
  /** The transition that made the selection. */
  transitionId: string;
  /** Null while the transition is held for an admin's approval. */
  confirmedAt: Date | null;
  /** False while the transition is held for an admin's approval. */
  isConfirmed: boolean;
  /** Keyed by proposal id; an admin's own attachment has null fields. */
  outcomes: Map<string, SelectionOutcome>;
  /** Every proposal the pipeline's budget walked, in its order. Read on request. */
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
  includeCount = false,
  db = defaultDb,
}: {
  processInstanceId: string;
  phaseId: string | null;
  /** The count is a row per walked proposal; most readers want the outcomes alone. */
  includeCount?: boolean;
  db?: DbClient;
}): Promise<InboundSelection | undefined> {
  if (!phaseId) {
    return undefined;
  }
  const latest = {
    where: { processInstanceId, toStateId: phaseId },
    orderBy: { transitionedAt: 'desc' },
    with: {
      transitionProposals: { columns: { proposalId: true, metadata: true } },
    },
  } as const;
  const inbound = includeCount
    ? await db.query.stateTransitionHistory.findFirst({
        ...latest,
        columns: { id: true, selectionConfirmedAt: true, transitionData: true },
      })
    : await db.query.stateTransitionHistory.findFirst({
        ...latest,
        columns: { id: true, selectionConfirmedAt: true },
      });
  if (!inbound) {
    return undefined;
  }

  const stored = storedCountSchema.safeParse(
    ('transitionData' in inbound ? inbound.transitionData : null) ?? {},
  );
  if (!stored.success) {
    logger.warn('Stored selection count does not match its schema', {
      processInstanceId,
      phaseId,
    });
  }

  return {
    transitionId: inbound.id,
    confirmedAt: inbound.selectionConfirmedAt,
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

const storedCountSchema = z.object({
  selectionCount: selectionCountSchema.optional(),
});
