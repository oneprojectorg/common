import { db } from '@op/db/client';
import { profiles, proposals, stateTransitionHistory } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { listProcessParticipants } from '../decision/listProcessParticipants';
import { listResultOutcomes } from '../decision/listResultNotificationRecipients';
import { normalizeBudget } from '../decision/proposalDataSchema';
import { resolveResultAmount } from '../decision/resultNotificationTemplate';
import { listMemberProfileRecipients } from '../email/recipients';
import {
  type TransitionContext,
  getTransitionContext,
  skipTransition,
  transitionContextSchema,
  withoutActor,
} from './recordPhaseTransitionActivity';
import { defineVerb } from './verbs/types';
import type {
  ProposalResultSnapshot,
  ResultsAnnouncementSnapshot,
} from './views';
import { PROPOSAL_RESULT_ANNOUNCED } from './views';

type DecisionResultsPayload = z.infer<
  typeof Events.decisionResultsNotified.schema
>;

type ResultsPayload = Pick<DecisionResultsPayload, 'transitionHistoryId'>;

export interface ProposalResultPayload {
  transitionHistoryId: string;
  proposalId: string;
  outcome: ProposalResultSnapshot['outcome'];
  amount: number | null;
  currency: string;
}

const proposalResultContextSchema = transitionContextSchema.extend({
  proposalTitle: z.string(),
  proposalProfileId: z.string(),
});

type ProposalResultContext = z.infer<typeof proposalResultContextSchema>;

const proposalBudgetSchema = z.object({ budget: z.unknown() });

export const listProposalResults = async (
  payload: DecisionResultsPayload,
): Promise<Array<ProposalResultPayload>> => {
  const resolved = await listResultOutcomes(payload);
  if (!resolved.ok) {
    return [];
  }

  return resolved.outcomes.map(({ proposal, allocated }) => {
    const parsed = proposalBudgetSchema.safeParse(proposal.proposalData);
    const { amount, currency } = resolveResultAmount({
      allocated: allocated ?? null,
      budget: normalizeBudget(parsed.success ? parsed.data.budget : undefined),
      processCurrency: resolved.processCurrency,
    });
    const outcome = allocated === undefined ? 'notSelected' : 'selected';

    return {
      transitionHistoryId: payload.transitionHistoryId,
      proposalId: proposal.id,
      outcome,
      amount: outcome === 'selected' ? amount : null,
      currency,
    };
  });
};

const confirmedBySchema = z.object({
  manualSelection: z.object({ byProfileId: z.string() }),
});

// The admin who confirmed the selection announced it, not whoever advanced.
const getResultsContext = async (
  transitionHistoryId: string,
): Promise<TransitionContext | null> => {
  const [transition, [row]] = await Promise.all([
    getTransitionContext(transitionHistoryId),
    db
      .select({ transitionData: stateTransitionHistory.transitionData })
      .from(stateTransitionHistory)
      .where(eq(stateTransitionHistory.id, transitionHistoryId))
      .limit(1),
  ]);

  if (!transition || !row) {
    return null;
  }

  const parsed = confirmedBySchema.safeParse(row.transitionData);
  const confirmedBy = parsed.success
    ? parsed.data.manualSelection.byProfileId
    : null;
  const [actor] = confirmedBy
    ? await db
        .select({ id: profiles.id, type: profiles.type })
        .from(profiles)
        .where(eq(profiles.id, confirmedBy))
        .limit(1)
    : [];

  return { ...transition, actor: actor ?? null };
};

export const resultsAnnouncedVerb = defineVerb({
  verb: Events.decisionResultsNotified.name,
  load: ({ transitionHistoryId }: ResultsPayload) =>
    getResultsContext(transitionHistoryId),
  contextSchema: transitionContextSchema,
  buildActivity: (context, { transitionHistoryId }) => ({
    actorId: context.actor?.id ?? null,
    objectType: 'phaseTransition',
    objectId: transitionHistoryId,
    targetType: 'decision',
    targetId: context.decisionProfileId,
    snapshot: {
      processName: context.processName,
      phaseName: context.toPhaseName,
      decisionSlug: context.decisionSlug,
    } satisfies ResultsAnnouncementSnapshot,
  }),
  skip: skipTransition,
  resolveRecipients: async ({ actor, processInstanceId }) =>
    withoutActor(
      actor,
      await listProcessParticipants({ processInstanceId }),
      'processUpdates',
    ),
  messages: {
    gone: 'Results are gone; nothing recorded',
    suppressed: 'Results are suppressed; no notification',
    noRecipients: 'No recipients',
  },
});

const getProposalResultContext = async ({
  transitionHistoryId,
  proposalId,
}: ProposalResultPayload): Promise<ProposalResultContext | null> => {
  const [results, [proposal]] = await Promise.all([
    getResultsContext(transitionHistoryId),
    db
      .select({
        proposalTitle: profiles.name,
        proposalProfileId: proposals.profileId,
      })
      .from(proposals)
      .innerJoin(profiles, eq(profiles.id, proposals.profileId))
      .where(eq(proposals.id, proposalId))
      .limit(1),
  ]);

  if (!results || !proposal) {
    return null;
  }

  return { ...results, ...proposal };
};

export const proposalResultAnnouncedVerb = defineVerb({
  verb: PROPOSAL_RESULT_ANNOUNCED,
  load: getProposalResultContext,
  contextSchema: proposalResultContextSchema,
  buildActivity: (
    context,
    { transitionHistoryId, proposalId, outcome, amount, currency },
  ) => ({
    actorId: context.actor?.id ?? null,
    objectType: 'phaseTransition',
    objectId: transitionHistoryId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      proposalTitle: context.proposalTitle,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
      outcome,
      amount,
      currency,
    } satisfies ProposalResultSnapshot,
  }),
  skip: skipTransition,
  resolveRecipients: async ({ actor, proposalProfileId }) =>
    withoutActor(
      actor,
      await listMemberProfileRecipients(proposalProfileId),
      'processUpdates',
    ),
  messages: {
    gone: 'Result is gone; nothing recorded',
    suppressed: 'Result is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
