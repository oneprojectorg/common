import { type DbClient, db as defaultDb } from '@op/db/client';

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
    columns: { selectionConfirmedAt: true },
    with: {
      transitionProposals: { columns: { proposalId: true, metadata: true } },
    },
  });
  if (!inbound) {
    return undefined;
  }

  return {
    isConfirmed: inbound.selectionConfirmedAt !== null,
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

const readNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
