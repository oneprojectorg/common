import type { SmsKeyword } from '@op/core/sms';

import {
  BallotCostError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  VoterNotEnrolledError,
} from '../../../utils';
import {
  isProposalCode,
  parseProposalCodes,
} from '../../sms/parseProposalCodes';
import { parseSmsLanguageSelection } from '../../sms/parseSmsLanguageSelection';
import { findChatSession, findLatestChatSession } from '../chatSession';
import {
  findPendingVoterEnrolment,
  findVoterEnrolment,
  isVoterEnrolled,
  pendingEnrolmentStep,
} from '../voterEnrolment';
import { getSmsDecisionDescription } from './getSmsDecisionDescription';
import {
  describeEnrolmentDecision,
  getSmsVotingDecision,
} from './getSmsVotingDecision';
import { listSmsDecisions } from './listSmsDecisions';
import {
  findCastBallot,
  findLatestCastBallotInstance,
  summarizeSmsBallot,
} from './smsBallot';
import { getSmsBallotProposal, listSmsBallotPage } from './smsBallotBrowse';

export interface SmsChatLine {
  id: string;
  slug: string;
  instanceId: string;
}

// The scope a command's reads run under. The SMS pipeline runs them inside
// its resolve-context step; the Twilio webhook runs them inline.
export interface SmsCommandScope {
  account: { authUserId: string };
  line: SmsChatLine | null;
}

const swallowUnreadable = async <T>(
  lookup: () => Promise<T>,
): Promise<T | null> => {
  try {
    return await lookup();
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof UnauthorizedError) {
      return null;
    }
    throw error;
  }
};

type RefusalDecision = { name: string; slug: string } | null;

export type SmsBallotRefusal =
  | { reason: 'unavailable' }
  | { reason: 'unpriced'; message: string }
  | { reason: 'not_enrolled' | 'closed'; decision: RefusalDecision };

export type SmsBallotRead<T> =
  | { ok: true; value: T }
  | ({ ok: false } & SmsBallotRefusal);

export const readSmsBallot = async <T>({
  authUserId,
  instanceId,
  decision,
  fn,
}: {
  authUserId: string;
  instanceId: string;
  decision?: RefusalDecision;
  fn: () => Promise<T>;
}): Promise<SmsBallotRead<T>> => {
  const lookupDecision = async (): Promise<RefusalDecision> => {
    const described = await swallowUnreadable(() =>
      describeEnrolmentDecision({ instanceId, authUserId }),
    );
    return described ? { name: described.name, slug: described.slug } : null;
  };
  const classify = async (
    reason: 'not_enrolled' | 'closed',
  ): Promise<SmsBallotRead<T>> => ({
    ok: false,
    reason,
    decision: decision !== undefined ? decision : await lookupDecision(),
  });
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    if (error instanceof VoterNotEnrolledError) {
      return classify('not_enrolled');
    }
    if (error instanceof NotFoundError || error instanceof UnauthorizedError) {
      return { ok: false, reason: 'unavailable' };
    }
    if (error instanceof BallotCostError) {
      return { ok: false, reason: 'unpriced', message: error.message };
    }
    if (error instanceof ValidationError) {
      return classify('closed');
    }
    throw error;
  }
};

const findBrowseInstance = async ({
  account,
  line,
}: SmsCommandScope): Promise<string | null> => {
  const session = await findLatestChatSession({
    authUserId: account.authUserId,
    ...(line ? { phoneNumberId: line.id } : {}),
  });
  return session?.processInstanceId ?? line?.instanceId ?? null;
};

export const findSmsBrowseSlugHint = async (
  { account, line }: SmsCommandScope,
  instanceId: string,
): Promise<string | null> => {
  if (line?.instanceId === instanceId) {
    return null;
  }
  const decision = await swallowUnreadable(() =>
    describeEnrolmentDecision({ instanceId, authUserId: account.authUserId }),
  );
  return decision?.slug ?? null;
};

// The same choice as a browse, then the ballot the voter cast last on the
// shared number, so a second SUBMIT finds it after the draft is gone.
export const findSmsBallotInstance = async (
  scope: SmsCommandScope,
): Promise<string | null> => {
  const fromBrowse = await findBrowseInstance(scope);
  if (fromBrowse || scope.line) {
    return fromBrowse;
  }
  return findLatestCastBallotInstance({
    authUserId: scope.account.authUserId,
  });
};

export type SmsBallotTarget =
  | { kind: 'needs_decision' }
  | { kind: 'cast'; instanceId: string }
  | { kind: 'ready'; instanceId: string };

export const findSmsBallotTarget = async (
  scope: SmsCommandScope,
): Promise<SmsBallotTarget> => {
  const instanceId = await findSmsBallotInstance(scope);
  if (!instanceId) {
    return { kind: 'needs_decision' };
  }
  const castId = await findCastBallot({
    authUserId: scope.account.authUserId,
    instanceId,
  });
  return castId ? { kind: 'cast', instanceId } : { kind: 'ready', instanceId };
};

type ShowResolution =
  | { mode: 'not_found'; echoedSlug: string }
  | {
      mode: 'decision';
      decision: NonNullable<
        Awaited<ReturnType<typeof getSmsDecisionDescription>>
      >;
    }
  | { mode: 'list'; decisions: Awaited<ReturnType<typeof listSmsDecisions>> };

export const resolveSmsShow = async (
  { account, line }: SmsCommandScope,
  argument: string | null,
): Promise<ShowResolution> => {
  const describe = (decisionSlug: string) =>
    swallowUnreadable(() =>
      getSmsDecisionDescription({
        authUserId: account.authUserId,
        decisionSlug,
      }),
    );
  if (argument) {
    const decision = await describe(argument);
    return decision
      ? { mode: 'decision', decision }
      : { mode: 'not_found', echoedSlug: argument };
  }
  if (line?.slug) {
    const decision = await describe(line.slug);
    if (decision) {
      return { mode: 'decision', decision };
    }
  }
  return {
    mode: 'list',
    decisions: await listSmsDecisions({ authUserId: account.authUserId }),
  };
};

export const resolveSmsBallotSummary = async (scope: SmsCommandScope) => {
  const { account } = scope;
  const target = await findSmsBallotTarget(scope);
  if (target.kind !== 'ready') {
    return target;
  }
  const { instanceId } = target;
  const read = await readSmsBallot({
    authUserId: account.authUserId,
    instanceId,
    fn: () =>
      summarizeSmsBallot({ authUserId: account.authUserId, instanceId }),
  });
  return { kind: 'summary' as const, instanceId, read };
};

export const resolveSmsBallotPage = async (
  { account, line }: SmsCommandScope,
  slug: string,
) => {
  const decision = await swallowUnreadable(() =>
    getSmsVotingDecision({
      authUserId: account.authUserId,
      decisionSlug: slug,
    }),
  );
  if (!decision) {
    return { kind: 'not_found' as const };
  }
  if (!decision.votingOpen) {
    return { kind: 'closed' as const, name: decision.name };
  }
  if (decision.enrolment) {
    const enrolment = await findVoterEnrolment({
      processInstanceId: decision.instanceId,
      authUserId: account.authUserId,
    });
    if (!isVoterEnrolled(enrolment)) {
      return { kind: 'register_first' as const, name: decision.name };
    }
  }
  const page = await readSmsBallot({
    authUserId: account.authUserId,
    instanceId: decision.instanceId,
    decision: { name: decision.name, slug: decision.slug },
    fn: () =>
      listSmsBallotPage({
        authUserId: account.authUserId,
        instanceId: decision.instanceId,
        phoneNumberId: line?.id,
      }),
  });
  return { kind: 'page' as const, instanceId: decision.instanceId, page };
};

export const resolveSmsNextBallotPage = async (scope: SmsCommandScope) => {
  const { account } = scope;
  const instanceId = await findBrowseInstance(scope);
  const session = instanceId
    ? await findChatSession({
        processInstanceId: instanceId,
        authUserId: account.authUserId,
      })
    : null;
  if (!session || session.pageCursor === null) {
    return { kind: 'not_started' as const };
  }
  const after = session.pageCursor;
  const page = await readSmsBallot({
    authUserId: account.authUserId,
    instanceId: session.processInstanceId,
    fn: () =>
      listSmsBallotPage({
        authUserId: account.authUserId,
        instanceId: session.processInstanceId,
        after,
      }),
  });
  return {
    kind: 'page' as const,
    instanceId: session.processInstanceId,
    page,
  };
};

export const resolveSmsProposalInfo = async (
  scope: SmsCommandScope,
  code: number,
) => {
  const { account } = scope;
  const instanceId = await findBrowseInstance(scope);
  if (!instanceId) {
    return { kind: 'needs_decision' as const };
  }
  const read = await readSmsBallot({
    authUserId: account.authUserId,
    instanceId,
    fn: () =>
      getSmsBallotProposal({
        authUserId: account.authUserId,
        instanceId,
        code,
      }),
  });
  if (!read.ok) {
    return { kind: 'refused' as const, instanceId, read };
  }
  if (!read.value) {
    const slug = await findSmsBrowseSlugHint(scope, instanceId);
    return { kind: 'miss' as const, slug };
  }
  return { kind: 'proposal' as const, proposal: read.value };
};

export type SmsFreeTextGate =
  | { kind: 'none' }
  | { kind: 'help' }
  | {
      kind: 'awaiting_address';
      instanceId: string;
      name: string;
      attestation: string;
    };

// 'awaiting_address' when a pending registration waits for an address,
// 'help' when the pending decision is unusable, 'none' when free text
// falls through to codes or help.
export const resolveSmsFreeTextGate = async (
  { account, line }: SmsCommandScope,
  codes: number[] | null,
): Promise<SmsFreeTextGate> => {
  const pending = await findPendingVoterEnrolment({
    authUserId: account.authUserId,
  });
  const pendingElsewhere =
    line !== null &&
    pending !== null &&
    pending.processInstanceId !== line.instanceId;
  if (!pending || (codes && pendingElsewhere)) {
    return { kind: 'none' };
  }
  const decision = await swallowUnreadable(() =>
    describeEnrolmentDecision({
      instanceId: pending.processInstanceId,
      authUserId: account.authUserId,
    }),
  );
  const rule = decision?.enrolment;
  if (!decision || !rule || !decision.votingOpen) {
    return { kind: 'help' };
  }
  const waitingOn = await pendingEnrolmentStep({
    processInstanceId: pending.processInstanceId,
    authUserId: account.authUserId,
    taxonomyTermId: pending.taxonomyTermId,
    rule,
  });
  if (waitingOn !== 'awaiting_address') {
    return { kind: 'none' };
  }
  return {
    kind: 'awaiting_address',
    instanceId: pending.processInstanceId,
    name: decision.name,
    attestation: rule.attestation,
  };
};

export type SmsPrepared =
  | { command: 'show'; data: Awaited<ReturnType<typeof resolveSmsShow>> }
  | {
      command: 'ballot-summary';
      data: Awaited<ReturnType<typeof resolveSmsBallotSummary>>;
    }
  | {
      command: 'proposals';
      data: Awaited<ReturnType<typeof resolveSmsBallotPage>>;
    }
  | {
      command: 'more';
      data: Awaited<ReturnType<typeof resolveSmsNextBallotPage>>;
    }
  | {
      command: 'info';
      data: Awaited<ReturnType<typeof resolveSmsProposalInfo>>;
    }
  | { command: 'free-text'; data: SmsFreeTextGate };

// Runs a read-only command's reads up front. The SMS pipeline calls this
// inside resolve-context so the command costs no step of its own; the
// mutation commands return null because their reads run next to their
// write, inside the command's own step.
export const prepareSmsCommand = async ({
  keyword,
  argument,
  body,
  account,
  line,
}: {
  keyword: SmsKeyword | null;
  argument: string | null;
  body: string | null;
  account: { authUserId: string };
  line: SmsChatLine | null;
}): Promise<SmsPrepared | null> => {
  const scope: SmsCommandScope = { account, line };
  switch (keyword) {
    case 'show':
      return { command: 'show', data: await resolveSmsShow(scope, argument) };
    case 'list':
    case 'done':
      return {
        command: 'ballot-summary',
        data: await resolveSmsBallotSummary(scope),
      };
    case 'proposals': {
      const slug = argument ?? line?.slug;
      return slug
        ? {
            command: 'proposals',
            data: await resolveSmsBallotPage(scope, slug),
          }
        : null;
    }
    case 'more':
      return { command: 'more', data: await resolveSmsNextBallotPage(scope) };
    case 'info': {
      const code =
        argument && isProposalCode(argument) ? Number(argument) : null;
      return code === null
        ? null
        : { command: 'info', data: await resolveSmsProposalInfo(scope, code) };
    }
    case null: {
      const text = body?.trim();
      if (
        !text ||
        parseProposalCodes(text) ||
        parseSmsLanguageSelection(text) !== null
      ) {
        return null;
      }
      return {
        command: 'free-text',
        data: await resolveSmsFreeTextGate(scope, null),
      };
    }
    default:
      return null;
  }
};
