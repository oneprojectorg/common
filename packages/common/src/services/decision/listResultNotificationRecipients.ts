import { db, eq, inArray } from '@op/db/client';
import {
  decisionProcessResultSelections,
  profiles,
  stateTransitionHistory,
  users,
} from '@op/db/schema';

import { CommonError } from '../../utils';
import { hasEmail } from '../../utils/email';
import {
  type EmailRecipient,
  listMemberProfileRecipientsByProfile,
} from '../email/recipients';
import { filterByNotificationPreference } from '../user/notificationPreferences';
import {
  getAttachedProposalIds,
  getProposalIdsForPhase,
} from './getProposalsForPhase';
import { getPhases } from './instancePhases';
import { normalizeBudget } from './proposalDataSchema';
import { readProposalTemplate } from './readProposalTemplate';
import {
  type ResultNotificationMessages,
  type ResultNotificationOutcome,
  type ResultNotificationValues,
  formatResultAmount,
  resultNotificationMessagesSchema,
} from './resultNotificationTemplate';
import type { TransitionData } from './schemas/transitionData';
import { getTemplateBudgetCurrency } from './templateBudget';
import { isProposalReachable } from './utils/proposal';

const DEFAULT_GREETING_NAME = 'there';

export interface ResultNotificationRecipient {
  email: string;
  /** App URLs address a proposal by its profile id, not its own id. */
  proposalProfileId: string;
  outcome: ResultNotificationOutcome;
  values: ResultNotificationValues;
}

export interface ResultNotification {
  processTitle: string;
  processProfileSlug: string;
  publishesResults: boolean;
  messages: ResultNotificationMessages;
  recipients: Array<ResultNotificationRecipient>;
}

export type ListResultNotificationRecipientsResult =
  | { ok: true; notification: ResultNotification }
  | {
      ok: false;
      reason: 'resultRetired' | 'transitionReverted' | 'noRecipients';
    };

/** `null`: selected without an amount. */
type AnnouncedSelection =
  | { ok: true; allocatedByProposalId: Map<string, string | null> }
  | { ok: false; reason: 'resultRetired' };

export interface ResultOutcome {
  proposal: {
    id: string;
    profileId: string;
    proposalData: unknown;
    profile: { name: string };
  };
  // `undefined`: not selected. `null`: selected without an amount.
  allocated: string | null | undefined;
}

export type ListResultOutcomesResult =
  | {
      ok: true;
      processTitle: string;
      processProfileSlug: string;
      publishesResults: boolean;
      phase: string;
      processCurrency: string;
      messages: ResultNotificationMessages | undefined;
      outcomes: Array<ResultOutcome>;
    }
  | {
      ok: false;
      reason: 'resultRetired' | 'transitionReverted' | 'noRecipients';
    };

/**
 * Which proposals the announcement covers, and how each one fared.
 *
 * Addresses the exact `decision_process_results` row that was published rather
 * than the latest successful one: `revertPhase` retires rows by flipping
 * `success`, and re-resolving after a revert would read an empty selection set
 * and tell every author they were not selected.
 */
export async function listResultOutcomes({
  processInstanceId,
  processResultId,
  transitionHistoryId,
  previousPhaseId,
}: {
  processInstanceId: string;
  processResultId?: string;
  transitionHistoryId: string;
  /** The phase whose membership defines the not-selected audience. */
  previousPhaseId: string;
}): Promise<ListResultOutcomesResult> {
  const publishesResults = processResultId !== undefined;
  const [selection, instance, composed] = await Promise.all([
    publishesResults
      ? getResultSelection({ processInstanceId, processResultId })
      : getAttachedProposalIds({ transitionHistoryId }).then(
          (ids): AnnouncedSelection => ({
            ok: true,
            allocatedByProposalId: new Map(ids.map((id) => [id, null])),
          }),
        ),
    db.query.processInstances.findFirst({
      where: { id: processInstanceId },
      with: { profile: true },
    }),
    readComposedMessages(transitionHistoryId),
  ]);

  // Retracted inside the debounce window, or never ours to begin with.
  if (!selection.ok) {
    return selection;
  }

  if (composed.isReverted) {
    return { ok: false, reason: 'transitionReverted' };
  }

  if (!instance?.profile) {
    throw new CommonError(
      `Process instance ${processInstanceId} has no associated profile`,
    );
  }

  const { allocatedByProposalId } = selection;
  const candidateIds = await getProposalIdsForPhase({
    instance,
    phaseId: previousPhaseId,
  });

  // Selected comes from the announced set, not the candidate pool: a proposal
  // created inside the final phase's own window can be selected without ever
  // belonging to the previous phase.
  const notSelectedIds = candidateIds.filter(
    (id) => !allocatedByProposalId.has(id),
  );
  const proposalIds = [...allocatedByProposalId.keys(), ...notSelectedIds];

  if (proposalIds.length === 0) {
    return { ok: false, reason: 'noRecipients' };
  }

  const [proposals, phases] = await Promise.all([
    db.query.proposals.findMany({
      where: { id: { in: proposalIds } },
      with: { profile: true },
    }),
    getPhases({ instance }),
  ]);

  return {
    ok: true,
    processTitle: instance.name,
    processProfileSlug: instance.profile.slug,
    publishesResults,
    phase:
      phases.find(({ phaseId }) => phaseId === composed.toStateId)?.name ?? '',
    processCurrency: getTemplateBudgetCurrency(
      readProposalTemplate(instance.instanceData),
    ),
    messages: composed.messages,
    outcomes: proposals.filter(isProposalReachable).map((proposal) => ({
      proposal,
      allocated: allocatedByProposalId.get(proposal.id),
    })),
  };
}

/** Who hears how the decision went, and the copy they need. */
export async function listResultNotificationRecipients(input: {
  processInstanceId: string;
  processResultId?: string;
  transitionHistoryId: string;
  previousPhaseId: string;
}): Promise<ListResultNotificationRecipientsResult> {
  const resolved = await listResultOutcomes(input);

  if (!resolved.ok) {
    return resolved;
  }

  const { messages, outcomes, phase, processCurrency } = resolved;

  if (!messages) {
    throw new CommonError(
      `Transition ${input.transitionHistoryId} carries no author notifications`,
    );
  }

  const audiences = await listMemberProfileRecipientsByProfile(
    outcomes.map(({ proposal }) => proposal.profileId),
  );
  const enabledAuthUserIds = new Set(
    (
      await filterByNotificationPreference({
        recipients: [...audiences.values()].flat(),
        category: 'processUpdates',
        channel: 'email',
      })
    ).map(({ authUserId }) => authUserId),
  );
  const names = await readAuthorNames(
    [...audiences.values()].flat().map(({ authUserId }) => authUserId),
  );

  const recipients = outcomes.flatMap(({ proposal, allocated }) =>
    toRecipients({
      proposal,
      allocated,
      audience: (audiences.get(proposal.profileId) ?? []).filter(
        ({ authUserId }) => enabledAuthUserIds.has(authUserId),
      ),
      names,
      phase,
      processCurrency,
    }),
  );

  if (recipients.length === 0) {
    return { ok: false, reason: 'noRecipients' };
  }

  // The batch sender's idempotency keys are chunk-index based, so a retry has
  // to rebuild the same list in the same order.
  recipients.sort(
    (a, b) =>
      a.proposalProfileId.localeCompare(b.proposalProfileId) ||
      a.email.localeCompare(b.email),
  );

  return {
    ok: true,
    notification: {
      processTitle: resolved.processTitle,
      processProfileSlug: resolved.processProfileSlug,
      publishesResults: resolved.publishesResults,
      messages,
      recipients,
    },
  };
}

async function getResultSelection({
  processInstanceId,
  processResultId,
}: {
  processInstanceId: string;
  processResultId: string;
}): Promise<AnnouncedSelection> {
  const resultRow = await db.query.decisionProcessResults.findFirst({
    where: { id: processResultId, processInstanceId },
  });

  if (!resultRow?.success) {
    return { ok: false, reason: 'resultRetired' };
  }

  const selections = await db
    .select({
      proposalId: decisionProcessResultSelections.proposalId,
      allocated: decisionProcessResultSelections.allocated,
    })
    .from(decisionProcessResultSelections)
    .where(
      eq(decisionProcessResultSelections.processResultId, processResultId),
    );

  return {
    ok: true,
    allocatedByProposalId: new Map(
      selections.map(({ proposalId, allocated }) => [proposalId, allocated]),
    ),
  };
}

/**
 * One message per (author, proposal). `allocated` is `undefined` for a proposal
 * the result row did not select, and `null` for one it selected without an
 * amount.
 */
function toRecipients({
  proposal,
  allocated,
  audience,
  names,
  phase,
  processCurrency,
}: {
  proposal: {
    id: string;
    profileId: string;
    proposalData: unknown;
    profile: { name: string };
  };
  allocated: string | null | undefined;
  audience: Array<EmailRecipient>;
  names: Map<string, string>;
  phase: string;
  /** Prices an award made to a proposal that asked for no budget. */
  processCurrency: string;
}): Array<ResultNotificationRecipient> {
  const outcome: ResultNotificationOutcome =
    allocated === undefined ? 'notSelected' : 'selected';
  const amount =
    outcome === 'selected'
      ? formatResultAmount({
          allocated: allocated ?? null,
          budget: normalizeBudget(
            (proposal.proposalData as { budget?: unknown } | null)?.budget,
          ),
          processCurrency,
        })
      : '';

  const seen = new Set<string>();

  return audience.filter(hasEmail).flatMap(({ authUserId, email }) => {
    const key = email.toLowerCase();
    if (seen.has(key)) {
      return [];
    }
    seen.add(key);

    return [
      {
        email,
        proposalProfileId: proposal.profileId,
        outcome,
        values: {
          name: names.get(authUserId) ?? DEFAULT_GREETING_NAME,
          proposal: proposal.profile.name,
          amount,
          phase,
        },
      },
    ];
  });
}

/**
 * Best-effort: `users.profileId` is nullable and an invited collaborator may
 * have no `users` row at all, so a missing name means a generic greeting,
 * never a dropped recipient.
 */
async function readAuthorNames(
  authUserIds: Array<string>,
): Promise<Map<string, string>> {
  if (authUserIds.length === 0) {
    return new Map();
  }

  const rows = await db
    .select({
      authUserId: users.authUserId,
      profileName: profiles.name,
      userName: users.name,
    })
    .from(users)
    .leftJoin(profiles, eq(profiles.id, users.profileId))
    .where(inArray(users.authUserId, [...new Set(authUserIds)]));

  return new Map(
    rows.flatMap(({ authUserId, profileName, userName }) => {
      const name = profileName ?? userName;
      return name ? [[authUserId, name] as const] : [];
    }),
  );
}

/**
 * Addressed by id rather than the latest transition: any row written afterwards
 * would hide the messages and silently send nothing. Re-validated because
 * `transitionData` is a shared jsonb bag several writers touch.
 */
async function readComposedMessages(transitionHistoryId: string): Promise<
  | { isReverted: true }
  | {
      isReverted: false;
      toStateId: string;
      messages?: ResultNotificationMessages;
    }
> {
  const [row] = await db
    .select({
      toStateId: stateTransitionHistory.toStateId,
      transitionData: stateTransitionHistory.transitionData,
    })
    .from(stateTransitionHistory)
    .where(eq(stateTransitionHistory.id, transitionHistoryId))
    .limit(1);

  if (!row) {
    return { isReverted: true };
  }

  const transitionData = row.transitionData as TransitionData | null;
  const parsed = resultNotificationMessagesSchema.safeParse(
    transitionData?.manualSelection?.resultNotifications,
  );

  return {
    isReverted: false,
    toStateId: row.toStateId,
    messages: parsed.success ? parsed.data : undefined,
  };
}
