import { db } from '@op/db/client';
import {
  ProcessStatus,
  decisionTransitionProposals,
  processInstances,
  profiles,
  proposals,
  stateTransitionHistory,
} from '@op/db/schema';
import { Events } from '@op/events';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { getPhases } from '../decision/instancePhases';
import { isLegacyInstanceData } from '../decision/isLegacyInstance';
import { listProcessParticipants } from '../decision/listProcessParticipants';
import {
  listMemberProfileRecipients,
  listProfileRecipients,
} from '../email/recipients';
import { profileRefSchema } from './postAudience';
import { defineVerb } from './verbs/types';
import type { VerbRecipient } from './verbs/types';
import type { PhaseTransitionSnapshot, ProposalAdvanceSnapshot } from './views';
import { PROPOSAL_ADVANCED } from './views';

type PhaseTransitionPayload = Pick<
  z.infer<typeof Events.phaseTransitioned.schema>,
  'transitionHistoryId'
>;

export interface ProposalAdvancePayload {
  transitionHistoryId: string;
  proposalId: string;
}

const transitionContextSchema = z.object({
  actor: profileRefSchema.nullable(),
  processInstanceId: z.string(),
  processName: z.string(),
  processStatus: z.string().nullable(),
  fromPhaseName: z.string(),
  toPhaseName: z.string(),
  decisionProfileId: z.string(),
  decisionSlug: z.string(),
  // The phase is announced once an admin confirms what entered it.
  selectionPending: z.boolean(),
});

type TransitionContext = z.infer<typeof transitionContextSchema>;

const proposalAdvanceContextSchema = transitionContextSchema.extend({
  transitionProposalId: z.string(),
  proposalTitle: z.string(),
  proposalProfileId: z.string(),
});

type ProposalAdvanceContext = z.infer<typeof proposalAdvanceContextSchema>;

export const listTransitionProposalIds = async (
  transitionHistoryId: string,
): Promise<Array<string>> =>
  (
    await db
      .select({ proposalId: decisionTransitionProposals.proposalId })
      .from(decisionTransitionProposals)
      .where(
        eq(
          decisionTransitionProposals.transitionHistoryId,
          transitionHistoryId,
        ),
      )
  ).map(({ proposalId }) => proposalId);

const getTransitionContext = async (
  transitionHistoryId: string,
): Promise<TransitionContext | null> => {
  const [row] = await db
    .select({
      fromStateId: stateTransitionHistory.fromStateId,
      toStateId: stateTransitionHistory.toStateId,
      selectionConfirmedAt: stateTransitionHistory.selectionConfirmedAt,
      actorId: profiles.id,
      actorType: profiles.type,
      instanceId: processInstances.id,
      instanceData: processInstances.instanceData,
      processName: processInstances.name,
      processStatus: processInstances.status,
      decisionProfileId: processInstances.profileId,
    })
    .from(stateTransitionHistory)
    .innerJoin(
      processInstances,
      eq(processInstances.id, stateTransitionHistory.processInstanceId),
    )
    .leftJoin(
      profiles,
      eq(profiles.id, stateTransitionHistory.triggeredByProfileId),
    )
    .where(eq(stateTransitionHistory.id, transitionHistoryId))
    .limit(1);

  if (!row?.decisionProfileId || !row.fromStateId) {
    return null;
  }

  const [decision, phases] = await Promise.all([
    db
      .select({ slug: profiles.slug })
      .from(profiles)
      .where(eq(profiles.id, row.decisionProfileId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    getPhases({
      instance: { id: row.instanceId, instanceData: row.instanceData },
    }),
  ]);
  const nameOf = (phaseId: string) =>
    phases.find((phase) => phase.phaseId === phaseId)?.name ?? null;
  const fromPhaseName = nameOf(row.fromStateId);
  const toPhaseName = nameOf(row.toStateId);

  if (!decision || !fromPhaseName || !toPhaseName) {
    return null;
  }

  return {
    actor:
      row.actorId && row.actorType
        ? { id: row.actorId, type: row.actorType }
        : null,
    processInstanceId: row.instanceId,
    processName: row.processName,
    processStatus: row.processStatus,
    fromPhaseName,
    toPhaseName,
    decisionProfileId: row.decisionProfileId,
    decisionSlug: decision.slug,
    selectionPending:
      row.selectionConfirmedAt === null &&
      !isLegacyInstanceData(row.instanceData),
  };
};

const skipTransition = ({
  processStatus,
  selectionPending,
}: TransitionContext): string | null => {
  if (processStatus === ProcessStatus.DRAFT) {
    return 'Decision is a draft; no notification';
  }
  if (selectionPending) {
    return 'Selection is not confirmed yet; no notification';
  }
  return null;
};

const withoutActor = async (
  actor: TransitionContext['actor'],
  recipients: ReadonlyArray<{ authUserId: string }>,
  category: VerbRecipient['category'],
): Promise<Array<VerbRecipient>> => {
  const actorIds = new Set(
    (actor ? await listProfileRecipients(actor) : []).map(
      ({ authUserId }) => authUserId,
    ),
  );
  return recipients
    .filter(({ authUserId }) => !actorIds.has(authUserId))
    .map(({ authUserId }) => ({
      authUserId,
      category,
      actionRequired: false,
    }));
};

export const phaseTransitionedVerb = defineVerb({
  verb: Events.phaseTransitioned.name,
  load: ({ transitionHistoryId }: PhaseTransitionPayload) =>
    getTransitionContext(transitionHistoryId),
  contextSchema: transitionContextSchema,
  buildActivity: (context, { transitionHistoryId }) => ({
    actorId: context.actor?.id ?? null,
    objectType: 'phaseTransition',
    objectId: transitionHistoryId,
    targetType: 'decision',
    targetId: context.decisionProfileId,
    snapshot: {
      processName: context.processName,
      fromPhaseName: context.fromPhaseName,
      toPhaseName: context.toPhaseName,
      decisionSlug: context.decisionSlug,
    } satisfies PhaseTransitionSnapshot,
  }),
  skip: skipTransition,
  resolveRecipients: async ({ actor, processInstanceId }) =>
    withoutActor(
      actor,
      await listProcessParticipants({ processInstanceId }),
      'processUpdates',
    ),
  messages: {
    gone: 'Phase move is gone; nothing recorded',
    suppressed: 'Phase move is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});

const getProposalAdvanceContext = async ({
  transitionHistoryId,
  proposalId,
}: ProposalAdvancePayload): Promise<ProposalAdvanceContext | null> => {
  const [transition, attached] = await Promise.all([
    getTransitionContext(transitionHistoryId),
    db
      .select({
        id: decisionTransitionProposals.id,
        proposalTitle: profiles.name,
        proposalProfileId: proposals.profileId,
      })
      .from(decisionTransitionProposals)
      .innerJoin(
        proposals,
        eq(proposals.id, decisionTransitionProposals.proposalId),
      )
      .innerJoin(profiles, eq(profiles.id, proposals.profileId))
      .where(
        and(
          eq(
            decisionTransitionProposals.transitionHistoryId,
            transitionHistoryId,
          ),
          eq(decisionTransitionProposals.proposalId, proposalId),
        ),
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!transition || !attached) {
    return null;
  }

  return {
    ...transition,
    transitionProposalId: attached.id,
    proposalTitle: attached.proposalTitle,
    proposalProfileId: attached.proposalProfileId,
  };
};

export const proposalAdvancedVerb = defineVerb({
  verb: PROPOSAL_ADVANCED,
  load: getProposalAdvanceContext,
  contextSchema: proposalAdvanceContextSchema,
  buildActivity: (context, { proposalId }) => ({
    actorId: context.actor?.id ?? null,
    objectType: 'proposalAdvance',
    objectId: context.transitionProposalId,
    targetType: 'proposal',
    targetId: proposalId,
    snapshot: {
      proposalTitle: context.proposalTitle,
      phaseName: context.toPhaseName,
      processName: context.processName,
      decisionSlug: context.decisionSlug,
      proposalProfileId: context.proposalProfileId,
    } satisfies ProposalAdvanceSnapshot,
  }),
  skip: skipTransition,
  resolveRecipients: async ({ actor, proposalProfileId }) =>
    withoutActor(
      actor,
      await listMemberProfileRecipients(proposalProfileId),
      'proposalsAndComments',
    ),
  messages: {
    gone: 'Proposal is no longer in the phase; nothing recorded',
    suppressed: 'Proposal advance is suppressed; no notification',
    noRecipients: 'No recipients',
  },
});
