import { and, asc, db, eq, inArray, isNull, sql } from '@op/db/client';
import {
  decisionsVoteDraftProposals,
  decisionsVoteDrafts,
  profiles,
  proposals,
} from '@op/db/schema';
import type { AmountUnit } from '@op/types/amountUnit';

import {
  BallotCostError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  VoteOutsideDistrictError,
  VoterNotEnrolledError,
} from '../../../utils';
import { getIndividualProfileId } from '../../access';
import { ensureBallotDraft, findBallotDraftWithPicks } from '../ballotDraft';
import { ensureChatSession } from '../chatSession';
import { isAtMost, sumAmounts } from '../fieldUnit';
import { getBallotProposalFilter } from '../getBallotProposalFilter';
import {
  getAmountsInUnit,
  getProposalCostsByForm,
} from '../getProposalCostsByForm';
import type { InstanceWithPhases } from '../instancePhases';
import { resolveVoterBudgetUnit } from '../resolveVoterBudgetUnit';
import { getInstanceCurrentPhase } from '../utils/instance';
import {
  getVoterBudget,
  getVoterCostField,
  isRankedVoting,
} from '../utils/phaseSettings';
import { submitVote } from '../voting';
import { loadBallotScope } from './smsBallotBrowse';

export interface SmsBallotPick {
  id: string;
  code: number | null;
  title: string;
  cost: number | null;
}

export interface SmsBallotSummary {
  decisionName: string;
  termLabel: string | null;
  unit: AmountUnit | null;
  budget: number | null;
  picks: SmsBallotPick[];
  allocated: number;
  remaining: number | null;
  ranked: boolean;
  maxPicks: number | null;
}

interface BallotKey {
  authUserId: string;
  instanceId: string;
}

const getPricing = async (
  instance: InstanceWithPhases<{
    instanceData: unknown;
    currentStateId: string | null;
    processId: string | null;
  }>,
) => {
  const phase = getInstanceCurrentPhase(instance);
  if (!phase) {
    throw new ValidationError('Voting is not open for this decision');
  }

  const budget = getVoterBudget(phase);
  const voterCostField = getVoterCostField(phase);
  const unit = await resolveVoterBudgetUnit({
    instance,
    phaseId: phase.phaseId,
    voterCostField,
  });
  if (budget !== undefined && !unit) {
    throw new BallotCostError(
      `Voting is misconfigured: "${voterCostField}" is not a priced field on the proposal template, so no ballot can be cast. Ask an admin to correct the decision.`,
    );
  }

  return {
    budget: budget ?? null,
    voterCostField,
    instanceData: instance.instanceData,
    processId: instance.processId,
    unit,
    ranked: isRankedVoting(phase),
    maxPicks: phase.rules?.voting?.maxVotesPerMember ?? null,
  };
};

interface PickRow {
  id: string;
  code: number | null;
  title: string;
  proposalData: unknown;
  formSchemaId: string | null;
}

const orderRows = <Row extends { id: string }>({
  ids,
  rowById,
}: {
  ids: readonly string[];
  rowById: ReadonlyMap<string, Row>;
}): Row[] =>
  ids.flatMap((id) => {
    const row = rowById.get(id);
    return row ? [row] : [];
  });

const getPickRows = async (ids: string[]): Promise<PickRow[]> => {
  if (ids.length === 0) {
    return [];
  }
  const rows = await db
    .select({
      id: proposals.id,
      code: proposals.shortCode,
      title: profiles.name,
      proposalData: proposals.proposalData,
      formSchemaId: proposals.formSchemaId,
    })
    .from(proposals)
    .innerJoin(profiles, eq(profiles.id, proposals.profileId))
    .where(
      and(
        inArray(proposals.id, ids),
        isNull(proposals.deletedAt),
        isNull(proposals.moderationDetachedAt),
      ),
    );
  return orderRows({
    ids,
    rowById: new Map(rows.map((row) => [row.id, row])),
  });
};

// Every draft mutation in this file is read-modify-write with no lock or
// version check. That is sound only while the SMS pipeline is the sole
// writer and serializes per sender: the Inngest concurrency key on `from`,
// and one phone per account. A second writer — web draft editing, a second
// phone per account, another Inngest environment on this database — needs
// a version column or an advisory lock on the draft first.
const savePicks = async (draftId: string, picks: string[]): Promise<void> => {
  if (picks.length === 0) {
    await db
      .delete(decisionsVoteDraftProposals)
      .where(eq(decisionsVoteDraftProposals.voteDraftId, draftId));
    return;
  }
  // The aggregate over `deleted` makes the delete finish before any insert,
  // so the partial (vote_draft_id, rank) unique index never sees old and new
  // ranks together.
  const values = sql.join(
    picks.map(
      (proposalId, index) =>
        sql`(${draftId}::uuid, ${proposalId}::uuid, ${index + 1}::integer)`,
    ),
    sql`, `,
  );
  await db.execute(sql`
    WITH deleted AS (
      DELETE FROM ${decisionsVoteDraftProposals}
      WHERE ${decisionsVoteDraftProposals.voteDraftId} = ${draftId}
      RETURNING 1
    )
    INSERT INTO ${decisionsVoteDraftProposals} (${sql.identifier(decisionsVoteDraftProposals.voteDraftId.name)}, ${sql.identifier(decisionsVoteDraftProposals.proposalId.name)}, ${sql.identifier(decisionsVoteDraftProposals.rank.name)})
    SELECT v.vote_draft_id, v.proposal_id, v.rank
    FROM (VALUES ${values}) AS v(vote_draft_id, proposal_id, rank)
    CROSS JOIN (SELECT count(*) AS removed FROM deleted) AS d
  `);
};

const readDraftPickIds = async (draftId: string): Promise<string[]> => {
  const pickRows = await db
    .select({ proposalId: decisionsVoteDraftProposals.proposalId })
    .from(decisionsVoteDraftProposals)
    .where(eq(decisionsVoteDraftProposals.voteDraftId, draftId))
    .orderBy(
      asc(decisionsVoteDraftProposals.rank),
      asc(decisionsVoteDraftProposals.createdAt),
    );
  return pickRows.map((row) => row.proposalId);
};

const getDraftPicks = async ({
  draft,
  stored,
  extraRows = [],
}: {
  draft: { id: string };
  stored: string[];
  extraRows?: readonly PickRow[];
}) => {
  const storedRows = await getPickRows(stored);
  const storedIds = new Set(storedRows.map((row) => row.id));
  const rows = [
    ...storedRows,
    ...extraRows.filter((row) => !storedIds.has(row.id)),
  ];
  const picks = stored.filter((id) => storedIds.has(id));
  if (picks.length !== stored.length) {
    await savePicks(draft.id, picks);
  }
  return { picks, rows };
};

const priceRows = async (
  rows: ReadonlyArray<{
    id: string;
    proposalData: unknown;
    formSchemaId: string | null;
  }>,
  pricing: Awaited<ReturnType<typeof getPricing>>,
): Promise<ReadonlyMap<string, number | null>> => {
  const { unit, voterCostField } = pricing;

  if (!unit || rows.length === 0) {
    return new Map(rows.map(({ id }) => [id, null]));
  }

  const unreadable = pricing.budget === null ? 'null' : 'throw';
  const costs = await getProposalCostsByForm({
    instanceData: pricing.instanceData,
    processId: pricing.processId,
    proposals: rows,
    voterCostField,
    unreadable,
  });

  return getAmountsInUnit({
    proposals: rows,
    costs,
    unit,
    voterCostField,
    unreadable,
  });
};

const summarize = (
  scope: { decisionName: string; termLabel: string | null },
  pricing: Awaited<ReturnType<typeof getPricing>>,
  rows: ReadonlyArray<{ id: string; code: number | null; title: string }>,
  costs: ReadonlyMap<string, number | null>,
): SmsBallotSummary => {
  const picks = rows.map((row) => ({
    id: row.id,
    code: row.code,
    title: row.title,
    cost: costs.get(row.id) ?? null,
  }));
  const allocated = sumAmounts(picks.map((pick) => pick.cost ?? 0));

  return {
    decisionName: scope.decisionName,
    termLabel: scope.termLabel,
    unit: pricing.unit ?? null,
    budget: pricing.budget,
    picks,
    allocated,
    remaining:
      pricing.budget === null ? null : sumAmounts([pricing.budget, -allocated]),
    ranked: pricing.ranked,
    maxPicks: pricing.maxPicks,
  };
};

export async function findCastBallot(key: BallotKey): Promise<string | null> {
  const profileId = await getIndividualProfileId(key.authUserId);
  const existing = await db.query.decisionsVoteSubmissions.findFirst({
    where: {
      processInstanceId: key.instanceId,
      submittedByProfileId: profileId,
    },
    columns: { id: true },
  });
  return existing?.id ?? null;
}

export async function summarizeSmsBallot(
  key: BallotKey,
): Promise<SmsBallotSummary> {
  const { picks, summarizePicks } = await getPickContext(key);
  return summarizePicks(picks);
}

export type SmsPickResult =
  | { status: 'added'; position: number; pick: SmsBallotPick }
  | { status: 'duplicate'; position: number; pick: SmsBallotPick }
  | { status: 'over_budget'; pick: SmsBallotPick; remaining: number }
  | { status: 'limit_reached'; pick: SmsBallotPick; limit: number }
  | { status: 'unknown'; code: number };

export async function addSmsBallotPicks({
  authUserId,
  instanceId,
  codes,
  phoneNumberId,
}: BallotKey & {
  codes: number[];
  /** The decision line the codes came in on, recorded on the session. */
  phoneNumberId?: string | null;
}): Promise<{
  results: SmsPickResult[];
  summary: SmsBallotSummary;
  hadPicks: boolean;
}> {
  const key = { authUserId, instanceId };
  const scope = await loadBallotScope(key);
  const [draft, pricing, ballotFilter] = await Promise.all([
    ensureBallotDraft({
      processInstanceId: instanceId,
      authUserId,
    }),
    getPricing(scope.instance),
    getBallotProposalFilter({
      instance: scope.instance,
      taxonomyTermId: scope.taxonomyTermId,
    }),
    ensureChatSession({
      processInstanceId: instanceId,
      authUserId,
      phoneNumberId,
    }),
  ]);
  // db.select: the ballot filter is a SQL predicate builder that db.query
  // cannot take.
  const candidateRows: PickRow[] =
    ballotFilter.isEmpty || codes.length === 0
      ? []
      : await db
          .select({
            id: proposals.id,
            code: proposals.shortCode,
            title: profiles.name,
            proposalData: proposals.proposalData,
            formSchemaId: proposals.formSchemaId,
          })
          .from(proposals)
          .innerJoin(profiles, eq(profiles.id, proposals.profileId))
          .where(
            and(
              ballotFilter.where(proposals),
              inArray(proposals.shortCode, codes),
            ),
          );
  const rowByCode = new Map(candidateRows.map((row) => [row.code, row]));
  const candidates = codes.map((code) => ({
    code,
    candidate: rowByCode.get(code) ?? null,
  }));
  const { picks: kept, rows } = await getDraftPicks({
    draft,
    stored: await readDraftPickIds(draft.id),
    extraRows: candidateRows,
  });
  const costs = await priceRows(rows, pricing);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const picks = [...kept];
  const results: SmsPickResult[] = [];
  for (const { code, candidate } of candidates) {
    const row = candidate ? rowById.get(candidate.id) : undefined;
    if (!candidate || !row) {
      results.push({ status: 'unknown', code });
      continue;
    }
    const pick = {
      id: row.id,
      code: row.code,
      title: row.title,
      cost: costs.get(row.id) ?? null,
    };
    const existing = picks.indexOf(row.id);
    if (existing !== -1) {
      results.push({ status: 'duplicate', position: existing + 1, pick });
      continue;
    }
    if (pricing.maxPicks !== null && picks.length >= pricing.maxPicks) {
      results.push({ status: 'limit_reached', pick, limit: pricing.maxPicks });
      continue;
    }
    const allocated = sumAmounts(picks.map((id) => costs.get(id) ?? 0));
    if (
      pricing.budget !== null &&
      pick.cost !== null &&
      !isAtMost({
        amount: sumAmounts([allocated, pick.cost]),
        limit: pricing.budget,
      })
    ) {
      results.push({
        status: 'over_budget',
        pick,
        remaining: sumAmounts([pricing.budget, -allocated]),
      });
      continue;
    }
    picks.push(row.id);
    results.push({ status: 'added', position: picks.length, pick });
  }

  if (picks.length !== kept.length) {
    await savePicks(draft.id, picks);
  }

  return {
    results,
    hadPicks: kept.length > 0,
    summary: summarize(
      scope,
      pricing,
      orderRows({ ids: picks, rowById }),
      costs,
    ),
  };
}

export type SmsPickChange =
  | { status: 'removed' | 'moved'; pick: SmsBallotPick; position: number }
  | { status: 'not_on_ballot'; code: number };

const getPickContext = async (key: BallotKey) => {
  const scope = await loadBallotScope(key);
  // One relational read returns the draft with its ordered pick ids, where
  // findBallotDraft plus a pick select paid two roundtrips.
  const [pricing, found] = await Promise.all([
    getPricing(scope.instance),
    findBallotDraftWithPicks({
      processInstanceId: key.instanceId,
      authUserId: key.authUserId,
    }),
  ]);
  const draft = found?.draft ?? null;
  const { picks, rows } = found
    ? await getDraftPicks({ draft: found.draft, stored: found.pickIds })
    : { picks: [], rows: [] };
  const rowById = new Map(rows.map((row) => [row.id, row]));

  const summarizePicks = async (
    pickIds: string[],
  ): Promise<SmsBallotSummary> => {
    const pickRows = orderRows({ ids: pickIds, rowById });
    const costs = await priceRows(pickRows, pricing);
    return summarize(scope, pricing, pickRows, costs);
  };

  return { draft, picks, rows, summarizePicks };
};

const findPick = ({
  picks,
  rows,
  code,
}: {
  picks: readonly string[];
  rows: readonly PickRow[];
  code: number;
}): { index: number; row: PickRow } | null => {
  const match = rows.find((row) => row.code === code);
  const index = match ? picks.indexOf(match.id) : -1;
  return match && index !== -1 ? { index, row: match } : null;
};

export async function removeSmsBallotPick({
  authUserId,
  instanceId,
  code,
}: BallotKey & { code: number }): Promise<{
  change: SmsPickChange;
  summary: SmsBallotSummary;
}> {
  const key = { authUserId, instanceId };
  const { draft, picks, rows, summarizePicks } = await getPickContext(key);
  const found = draft ? findPick({ picks, rows, code }) : null;

  if (!draft || !found) {
    return {
      change: { status: 'not_on_ballot', code },
      summary: await summarizePicks(picks),
    };
  }

  const nextPicks = [...picks];
  nextPicks.splice(found.index, 1);
  await savePicks(draft.id, nextPicks);

  return {
    change: {
      status: 'removed',
      position: found.index + 1,
      pick: {
        id: found.row.id,
        code,
        title: found.row.title,
        cost: null,
      },
    },
    summary: await summarizePicks(nextPicks),
  };
}

export async function moveSmsBallotPick({
  authUserId,
  instanceId,
  code,
  position,
}: BallotKey & { code: number; position: number }): Promise<{
  change: SmsPickChange;
  summary: SmsBallotSummary;
}> {
  const key = { authUserId, instanceId };
  const { draft, picks, rows, summarizePicks } = await getPickContext(key);
  const found = draft ? findPick({ picks, rows, code }) : null;

  if (!draft || !found) {
    return {
      change: { status: 'not_on_ballot', code },
      summary: await summarizePicks(picks),
    };
  }

  const target = Math.min(Math.max(position, 1), picks.length) - 1;
  const nextPicks = [...picks];
  nextPicks.splice(found.index, 1);
  nextPicks.splice(target, 0, found.row.id);
  await savePicks(draft.id, nextPicks);
  const summary = await summarizePicks(nextPicks);
  const pick = summary.picks.find((entry) => entry.id === found.row.id);

  if (!pick) {
    throw new ConflictError('The moved pick is missing from the summary');
  }

  return {
    change: { status: 'moved', position: target + 1, pick },
    summary,
  };
}

export type SmsBallotSubmission =
  | { status: 'submitted'; voteSubmissionId: string }
  | { status: 'already_submitted'; voteSubmissionId: string }
  | { status: 'empty' }
  | { status: 'not_enrolled' }
  | { status: 'outside_scope' }
  | { status: 'unavailable' }
  | { status: 'refused'; reason: string };

export async function submitSmsBallot({
  authUserId,
  instanceId,
}: BallotKey): Promise<SmsBallotSubmission> {
  const existing = await findCastBallot({ authUserId, instanceId });

  if (existing) {
    return { status: 'already_submitted', voteSubmissionId: existing };
  }

  const draft = await ensureBallotDraft({
    processInstanceId: instanceId,
    authUserId,
  });
  const { picks } = await getDraftPicks({
    draft,
    stored: await readDraftPickIds(draft.id),
  });

  if (picks.length === 0) {
    return { status: 'empty' };
  }

  try {
    const result = await submitVote({
      data: {
        processInstanceId: instanceId,
        selectedProposalIds: picks,
        authUserId,
      },
      authUserId,
    });
    return { status: 'submitted', voteSubmissionId: result.id };
  } catch (error) {
    if (error instanceof VoterNotEnrolledError) {
      return { status: 'not_enrolled' };
    }
    if (error instanceof VoteOutsideDistrictError) {
      return { status: 'outside_scope' };
    }
    if (error instanceof ValidationError) {
      return { status: 'refused', reason: error.message };
    }
    if (error instanceof UnauthorizedError || error instanceof NotFoundError) {
      return { status: 'unavailable' };
    }
    throw error;
  }
}

export async function deleteBallotDraft({
  authUserId,
  instanceId,
}: BallotKey): Promise<void> {
  const profileId = await getIndividualProfileId(authUserId);
  await db
    .delete(decisionsVoteDrafts)
    .where(
      and(
        eq(decisionsVoteDrafts.processInstanceId, instanceId),
        eq(decisionsVoteDrafts.profileId, profileId),
      ),
    );
}

export async function findLatestCastBallotInstance({
  authUserId,
}: {
  authUserId: string;
}): Promise<string | null> {
  const profileId = await getIndividualProfileId(authUserId);
  const [latest] = await db.query.decisionsVoteSubmissions.findMany({
    where: { submittedByProfileId: profileId },
    columns: { processInstanceId: true },
    orderBy: { createdAt: 'desc' },
    limit: 1,
  });
  return latest?.processInstanceId ?? null;
}
