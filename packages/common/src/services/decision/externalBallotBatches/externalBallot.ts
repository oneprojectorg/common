import {
  type DbClient,
  and,
  asc,
  db as defaultDb,
  eq,
  isNotNull,
} from '@op/db/client';
import {
  type ExternalBallotBatchSnapshot,
  ProcessStatus,
  decisionBoundaries,
  taxonomyTerms,
} from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../../utils/error';
import {
  type BallotInstance,
  formatBallotAmount,
} from '../ballotProposalCosts';
import { getInboundSelection } from '../getInboundSelection';
import {
  type BallotProposalListItem,
  listBallotProposals,
} from '../listBallotProposals';
import type { PhaseInstanceData } from '../schemas/instanceData';
import { getRankPoints } from '../selectionPipeline/getRankPoints';
import { getSelectionBudget } from '../selectionPipeline/getSelectionBudget';
import { getInstanceCurrentPhase } from '../utils/instance';
import {
  allowsExternalBallots,
  getBallotPhase,
  getMaxVotesPerMember,
  getVoterBudget,
  getVoterEnrolment,
  isRankedVoting,
} from '../utils/phaseSettings';
import { EXTERNAL_BALLOT_PROPOSAL_PAGE_SIZE } from './constants';
import { ExternalBallotUnavailableError } from './errors';
import type { ExternalBallotBlocker } from './schemas';

export type ExternalBallotInstance = BallotInstance & {
  status: string | null;
};

type ExternalBallotRules =
  | { blocker: ExternalBallotBlocker }
  | {
      blocker: null;
      /** The phase whose voting rules the ballot follows; see {@link getBallotPhase}. */
      phase: PhaseInstanceData;
      /**
       * Names the selection the ballot is drawn from: the latest transition
       * into the current phase, when it was confirmed, and how many
       * proposals it attached. Two equal marks mean that no writer changed
       * the selection in between.
       */
      selectionMark: string;
    };

interface BallotCategoryTerm {
  id: string;
  name: string;
}

interface BallotCategoryScope {
  /** Empty when the phase has one ballot for the whole decision. */
  categories: BallotCategoryTerm[];
  isCategoryRequired: boolean;
}

/** What the phase needs before a ballot can be issued; proposals are counted apart. */
export async function getExternalBallotRules({
  instance,
  db = defaultDb,
}: {
  instance: Pick<
    ExternalBallotInstance,
    'id' | 'currentStateId' | 'phases' | 'status'
  >;
  db?: DbClient;
}): Promise<ExternalBallotRules> {
  if (instance.status !== ProcessStatus.PUBLISHED) {
    return { blocker: 'not_published' };
  }

  const currentPhase = getInstanceCurrentPhase(instance);

  if (!currentPhase) {
    return { blocker: 'not_voting_phase' };
  }

  // The current phase turns printing on, also when it takes no votes itself.
  if (!allowsExternalBallots(currentPhase)) {
    return { blocker: 'not_enabled' };
  }

  const phase = getBallotPhase(instance);

  if (!phase) {
    return { blocker: 'not_voting_phase' };
  }

  // A phase no transition entered has no selection to confirm. A develop
  // phase confirms its selection when its entries are published.
  const inbound = await getInboundSelection({
    processInstanceId: instance.id,
    phaseId: currentPhase.phaseId,
    db,
  });

  if (inbound && !inbound.isConfirmed) {
    return { blocker: 'selection_unconfirmed' };
  }

  return {
    blocker: null,
    phase,
    selectionMark: inbound
      ? [
          inbound.transitionId,
          inbound.confirmedAt?.toISOString() ?? 'unconfirmed',
          inbound.outcomes.size,
        ].join(':')
      : 'no-transition',
  };
}

/**
 * The categories a voter's ballot can be scoped to: the terms the decision's
 * boundaries link to, which enrolment stores on the voter. A phase with no
 * enrolment step scopes no ballot.
 */
export async function getBallotCategoryScope({
  profileId,
  phase,
}: {
  profileId: string;
  phase: PhaseInstanceData | null;
}): Promise<BallotCategoryScope> {
  const enrolment = phase && getVoterEnrolment(phase);

  if (!enrolment) {
    return { categories: [], isCategoryRequired: false };
  }

  // db.select: DISTINCT over a join, which db.query cannot express.
  const categories = await defaultDb
    .selectDistinct({ id: taxonomyTerms.id, name: taxonomyTerms.label })
    .from(decisionBoundaries)
    .innerJoin(
      taxonomyTerms,
      eq(taxonomyTerms.id, decisionBoundaries.taxonomyTermId),
    )
    .where(
      and(
        eq(decisionBoundaries.profileId, profileId),
        isNotNull(decisionBoundaries.taxonomyTermId),
      ),
    )
    .orderBy(asc(taxonomyTerms.label), asc(taxonomyTerms.id));

  return {
    categories,
    // Without the boundary rule a voter outside every boundary still votes,
    // on the ballot of the whole decision.
    isCategoryRequired: enrolment.boundary && categories.length > 0,
  };
}

/**
 * What a ballot issued now shows. Throws when the decision cannot issue one, or
 * when `taxonomyTermId` is not a ballot of this phase.
 */
export async function getExternalBallot({
  instance,
  profileId,
  taxonomyTermId,
}: {
  instance: ExternalBallotInstance;
  profileId: string;
  taxonomyTermId?: string;
}): Promise<{
  phaseId: string;
  /** {@link getBallotRulesMark} of the phase the ballot was built from. */
  rulesMark: string;
  snapshot: ExternalBallotBatchSnapshot;
  /** The selection mark of the rules, as it was before the proposals were read. */
  selectionMark: string;
}> {
  const rules = await getExternalBallotRules({ instance });

  if (rules.blocker !== null) {
    throw new ExternalBallotUnavailableError(rules.blocker);
  }

  const { phase, selectionMark } = rules;
  const [category, decision] = await Promise.all([
    assertBallotCategory({ profileId, phase, taxonomyTermId }),
    defaultDb.query.profiles.findFirst({
      where: { id: profileId },
      columns: { name: true },
    }),
  ]);

  if (!decision) {
    throw new NotFoundError('Decision profile', profileId);
  }

  const proposals = await listEveryBallotProposal({ instance, taxonomyTermId });

  if (proposals.length === 0) {
    throw new ExternalBallotUnavailableError('no_proposals');
  }

  const settings = phase.settings ?? {};
  const isRanked = isRankedVoting(phase);
  // A phase with no limit lets a voter mark every proposal.
  const rankCount = Math.min(
    getMaxVotesPerMember(phase) ?? proposals.length,
    proposals.length,
  );
  // The pipeline spends one budget over the whole decision; a ballot for one
  // category states that same total.
  const budgetAmount = getSelectionBudget({
    pipeline: phase.selectionPipeline,
    settings,
  });
  const voterBudgetAmount = getVoterBudget(phase);
  const [budget, voterBudget] = await Promise.all(
    [budgetAmount, voterBudgetAmount].map((amount) =>
      amount == null ? null : formatBallotAmount({ instance, phase, amount }),
    ),
  );

  return {
    phaseId: phase.phaseId,
    rulesMark: getBallotRulesMark(phase),
    selectionMark,
    snapshot: {
      decisionName: decision.name,
      categoryName: category?.name ?? null,
      isRanked,
      rankCount,
      rankPoints: isRanked
        ? getRankPoints({
            pipeline: phase.selectionPipeline,
            settings,
            rankCount,
          })
        : null,
      budget: budget ?? null,
      voterBudget: voterBudget ?? null,
      proposals: proposals.map(({ id, code, title, cost }) => ({
        id,
        shortCode: code,
        title,
        cost,
      })),
    },
  };
}

/**
 * Names the phase settings a ballot is built from: its voting rules, its
 * selection pipeline and its settings. Two equal marks mean that a ballot
 * built from either phase states the same ranks, points and budget.
 */
export function getBallotRulesMark(phase: PhaseInstanceData): string {
  return JSON.stringify([
    phase.rules?.voting ?? null,
    phase.selectionPipeline ?? null,
    phase.settings ?? null,
  ]);
}

async function assertBallotCategory({
  profileId,
  phase,
  taxonomyTermId,
}: {
  profileId: string;
  phase: PhaseInstanceData;
  taxonomyTermId: string | undefined;
}): Promise<BallotCategoryTerm | null> {
  const { categories, isCategoryRequired } = await getBallotCategoryScope({
    profileId,
    phase,
  });

  if (!taxonomyTermId) {
    if (isCategoryRequired) {
      throw new ValidationError(
        'This voting phase has one ballot for each category. Choose the category to issue.',
      );
    }

    return null;
  }

  const category = categories.find(({ id }) => id === taxonomyTermId);

  if (!category) {
    throw new ValidationError(
      'taxonomyTermId is not a category this voting phase has a ballot for.',
    );
  }

  return category;
}

async function listEveryBallotProposal({
  instance,
  taxonomyTermId,
}: {
  instance: BallotInstance;
  taxonomyTermId: string | undefined;
}): Promise<BallotProposalListItem[]> {
  const proposals: BallotProposalListItem[] = [];
  let after: number | undefined;

  do {
    const page = await listBallotProposals({
      instance,
      taxonomyTermId,
      after,
      limit: EXTERNAL_BALLOT_PROPOSAL_PAGE_SIZE,
    });
    proposals.push(...page.items);
    after = page.nextCursor ?? undefined;
  } while (after !== undefined);

  return proposals;
}
