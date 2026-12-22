import { trackSmsEvent } from '@op/analytics/sms';
import {
  type Geocode,
  type SupportedLocale,
  NotFoundError,
  type SmsBallotRefusal,
  type SmsBallotSummary,
  type SmsComposedReply,
  type SmsPickChange,
  type SmsPrepared,
  UnauthorizedError,
  addSmsBallotPicks,
  affirmVoterAttestation,
  composeSmsBallotCastGuardReply,
  composeSmsBallotNeedsDecisionReply,
  composeSmsBallotPageReply,
  composeSmsBallotRefusalReply,
  composeSmsBallotSummaryReply,
  composeSmsCommandListReply,
  composeSmsHelpReply,
  composeSmsNextPageReply,
  composeSmsNotFoundReply,
  composeSmsProposalInfoReply,
  composeSmsShowReply,
  deleteBallotDraft,
  describeEnrolmentDecision,
  findPendingVoterEnrolment,
  findBallotDraft,
  findSmsBallotInstance,
  findSmsBallotTarget,
  findSmsBrowseSlugHint,
  findVoterEnrolment,
  formatUnitAmount,
  formatSmsLanguageConfirmation,
  formatSmsLanguageMenu,
  setUserLocale,
  translateSmsAttestation,
  translateSmsProposalTitles,
  isProposalCode,
  isVoterEnrolled,
  parseProposalCodes,
  parseSmsLanguageSelection,
  pendingEnrolmentStep,
  formatSmsAddressLookupFailed,
  formatSmsBallotOutsideScope,
  formatSmsBallotUnavailable,
  formatSmsInfoNeedsCode,
  formatSmsMoveUsage,
  formatSmsProposalsNeedsDecision,
  formatSmsRemoveUsage,
  formatSmsVoteNeedsDecision,
  formatSmsAddressNotFound,
  formatSmsAddressOutside,
  formatSmsAddressResolved,
  formatSmsBallotAlreadySubmitted,
  formatSmsBallotEmptySubmit,
  formatSmsBallotSubmitted,
  formatSmsBallotRefused,
  formatSmsEnrolled,
  formatSmsEnrolmentWelcome,
  formatSmsNoEnrolmentNeeded,
  formatSmsNotOnYourBallot,
  formatSmsNothingToAffirm,
  formatSmsPickDuplicate,
  formatSmsPickLimitReached,
  formatSmsPickMoved,
  formatSmsPickOverBudget,
  formatSmsPickRemoved,
  formatSmsPicksAdded,
  formatSmsProposalNotOnBallot,
  formatSmsRegisterFirst,
  formatSmsVotingClosed,
  getSmsVotingDecision,
  setSessionPageCursor,
  moveSmsBallotPick,
  readSmsBallot,
  removeSmsBallotPick,
  resolveSmsBallotPage,
  resolveSmsBallotSummary,
  resolveSmsFreeTextGate,
  resolveSmsNextBallotPage,
  resolveSmsProposalInfo,
  resolveSmsShow,
  resolveVoterAddress,
  startVoterEnrolment,
  submitSmsBallot,
} from '@op/common';
import { Events, inngest } from '@op/events';
import type { GetStepTools } from 'inngest';

export interface SmsReplyRejected {
  message: 'reply rejected';
  reason: string;
}

export interface SmsCommandResult {
  message: string;
  reason?: string;
  count?: number;
}

export type SmsDeliver = (
  stepId: string,
  label: string,
  body: string,
) => Promise<SmsReplyRejected | null>;

export interface ChatLine {
  id: string;
  slug: string;
  instanceId: string;
}

export interface SmsCommandContext {
  step: GetStepTools<typeof inngest>;
  account: { authUserId: string; locale: SupportedLocale };
  argument: string | null;
  body: string | null;
  line: ChatLine | null;
  deliver: SmsDeliver;
  geocode: Geocode;
  // The command's reads, already run inside resolve-context. null for the
  // mutation commands and for an in-flight run whose memoized
  // resolve-context predates the field; the handlers then fall back to
  // their own read step.
  prepared: SmsPrepared | null;
}

export type SmsCommandHandler = (
  context: SmsCommandContext,
) => Promise<SmsCommandResult>;

const deliverAll = async ({
  deliver,
  stepId,
  label,
  bodies,
  message,
}: {
  deliver: SmsDeliver;
  stepId: string;
  label: string;
  bodies: string[];
  message: string;
}): Promise<SmsCommandResult> => {
  for (const [index, body] of bodies.entries()) {
    const failed = await deliver(
      index === 0 ? stepId : `${stepId}-${index + 1}`,
      label,
      body,
    );
    if (failed) {
      return failed;
    }
  }
  return { message };
};

const notFoundReply = (
  deliver: SmsDeliver,
  echoedSlug: string | null,
  locale: SupportedLocale,
): Promise<SmsCommandResult> =>
  deliverAll({ deliver, ...composeSmsNotFoundReply(echoedSlug, locale) });

// Sends a composed reply, then saves the browse cursor it carries. The
// cursor write runs in its own step: a retry after the send must not
// resend, and the write is idempotent.
const deliverComposed = async (
  { step, account, deliver }: SmsCommandContext,
  composed: SmsComposedReply,
): Promise<SmsCommandResult> => {
  const sent = await deliverAll({ deliver, ...composed });
  if (composed.cursor && sent.message !== 'reply rejected') {
    const { stepId, instanceId, pageCursor } = composed.cursor;
    await step.run(stepId, () =>
      setSessionPageCursor({
        processInstanceId: instanceId,
        authUserId: account.authUserId,
        pageCursor,
      }),
    );
  }
  return sent;
};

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

export const infoHelp: SmsCommandHandler = ({ account, deliver }) =>
  deliverAll({ deliver, ...composeSmsCommandListReply(account.locale) });

export const language: SmsCommandHandler = async ({ account, deliver }) => {
  const failed = await deliver(
    'send-language-menu',
    'Language menu',
    formatSmsLanguageMenu(account.locale),
  );
  return failed ?? { message: 'language menu sent' };
};

export const show: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const resolved =
    context.prepared?.command === 'show'
      ? context.prepared.data
      : await step.run('resolve-show', () =>
          resolveSmsShow(context, context.argument),
        );

  const composed = composeSmsShowReply(resolved, account.locale);
  const result = await deliverAll({ deliver, ...composed });
  return composed.count !== undefined && result.message === composed.message
    ? { ...result, count: composed.count }
    : result;
};

export const vote: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const slug = context.argument ?? context.line?.slug;

  if (!slug) {
    return deliverAll({
      deliver,
      stepId: 'send-vote-needs-decision',
      label: 'Vote needs a decision',
      bodies: [formatSmsVoteNeedsDecision(account.locale)],
      message: 'vote needs a decision',
    });
  }

  const resolved = await step.run('resolve-vote-context', async () => {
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
    const rule = decision.enrolment;
    if (!rule) {
      return {
        kind: 'no_enrolment' as const,
        name: decision.name,
        slug: decision.slug,
        instanceId: decision.instanceId,
      };
    }
    const key = {
      processInstanceId: decision.instanceId,
      authUserId: account.authUserId,
    };
    const pending = await findPendingVoterEnrolment(key);
    if (pending) {
      const waitingOn = await pendingEnrolmentStep({
        processInstanceId: decision.instanceId,
        authUserId: account.authUserId,
        taxonomyTermId: pending.taxonomyTermId,
        rule,
      });
      return waitingOn === 'awaiting_agree'
        ? {
            kind: 'pending_agree' as const,
            name: decision.name,
            termLabel: pending.termLabel,
            attestation: await translateSmsAttestation({
              instanceId: decision.instanceId,
              attestation: rule.attestation,
              locale: account.locale,
            }),
          }
        : { kind: 'pending_welcome' as const, name: decision.name };
    }
    const existing = await findVoterEnrolment(key);
    if (isVoterEnrolled(existing)) {
      return {
        kind: 'enrolled' as const,
        name: decision.name,
        slug: decision.slug,
        instanceId: decision.instanceId,
        budget: decision.budget,
      };
    }
    // Start the registration here rather than in a second step: on a retry
    // after the start committed, the pending read above routes to the
    // pending kinds, whose replies match the started ones.
    const started = await startVoterEnrolment({
      processInstanceId: decision.instanceId,
      authUserId: account.authUserId,
    });
    return {
      kind: 'started' as const,
      name: decision.name,
      attestation: await translateSmsAttestation({
        instanceId: decision.instanceId,
        attestation: rule.attestation,
        locale: account.locale,
      }),
      waitingOn: await pendingEnrolmentStep({
        processInstanceId: decision.instanceId,
        authUserId: account.authUserId,
        taxonomyTermId: started.taxonomyTermId,
        rule,
      }),
    };
  });

  const resendAttestation = (
    name: string,
    attestation: string,
    termLabel: string | null,
    message: string,
  ) =>
    deliverAll({
      deliver,
      stepId: 'send-attestation-again',
      label: 'Attestation reply',
      bodies: formatSmsAddressResolved({
        termLabel,
        decisionName: name,
        attestation,
        locale: account.locale,
      }),
      message,
    });

  const enrolmentWelcome = (name: string) =>
    deliverAll({
      deliver,
      stepId: 'send-enrolment-welcome',
      label: 'Registration welcome',
      bodies: formatSmsEnrolmentWelcome({
        decisionName: name,
        locale: account.locale,
      }),
      message: 'enrolment started',
    });

  switch (resolved.kind) {
    case 'not_found':
      return notFoundReply(deliver, context.argument, account.locale);
    case 'closed':
      return deliverAll({
        deliver,
        stepId: 'send-voting-closed',
        label: 'Voting closed reply',
        bodies: formatSmsVotingClosed({
          decisionName: resolved.name,
          locale: account.locale,
        }),
        message: 'voting closed',
      });
    case 'no_enrolment':
      return deliverAll({
        deliver,
        stepId: 'send-no-enrolment-needed',
        label: 'No enrolment needed reply',
        bodies: formatSmsNoEnrolmentNeeded({
          decisionName: resolved.name,
          slug:
            context.line?.instanceId === resolved.instanceId
              ? null
              : resolved.slug,
          locale: account.locale,
        }),
        message: 'no enrolment needed',
      });
    case 'pending_agree':
      return resendAttestation(
        resolved.name,
        resolved.attestation,
        resolved.termLabel,
        'attestation resent',
      );
    case 'pending_welcome':
      return enrolmentWelcome(resolved.name);
    case 'enrolled':
      return deliverAll({
        deliver,
        stepId: 'send-already-enrolled',
        label: 'Already registered reply',
        bodies: formatSmsEnrolled({
          decisionName: resolved.name,
          termLabel: null,
          budget: resolved.budget,
          slug:
            context.line?.instanceId === resolved.instanceId
              ? null
              : resolved.slug,
          locale: account.locale,
        }),
        message: 'already enrolled',
      });
    case 'started':
      break;
  }

  if (resolved.waitingOn === 'awaiting_agree') {
    return resendAttestation(
      resolved.name,
      resolved.attestation,
      null,
      'attestation sent',
    );
  }

  return enrolmentWelcome(resolved.name);
};

export const agree: SmsCommandHandler = async (context) => {
  const { step, account, deliver, line } = context;
  const nothingToAffirm = () =>
    deliverAll({
      deliver,
      stepId: 'send-nothing-to-affirm',
      label: 'Nothing to affirm reply',
      bodies: formatSmsNothingToAffirm(account.locale),
      message: 'nothing to affirm',
    });

  // One step resolves the pending registration and affirms it. On a retry
  // after the affirmation committed, the gate reads 'nothing' - the same
  // reply a second AGREE text gets today.
  const resolved = await step.run('affirm-attestation', async () => {
    const pending = await findPendingVoterEnrolment({
      authUserId: account.authUserId,
    });
    if (!pending) {
      return { kind: 'nothing' as const };
    }
    const decision = await swallowUnreadable(() =>
      describeEnrolmentDecision({
        instanceId: pending.processInstanceId,
        authUserId: account.authUserId,
      }),
    );
    const rule = decision?.enrolment;
    if (!decision || !rule || !decision.votingOpen) {
      return { kind: 'nothing' as const };
    }
    const waitingOn = await pendingEnrolmentStep({
      processInstanceId: pending.processInstanceId,
      authUserId: account.authUserId,
      taxonomyTermId: pending.taxonomyTermId,
      rule,
    });
    if (waitingOn !== 'awaiting_agree') {
      return { kind: 'nothing' as const };
    }
    await affirmVoterAttestation({
      processInstanceId: pending.processInstanceId,
      authUserId: account.authUserId,
      channel: 'sms',
    });
    return {
      kind: 'affirmed' as const,
      instanceId: pending.processInstanceId,
      termLabel: pending.termLabel,
      name: decision.name,
      slug: decision.slug,
      budget: decision.budget,
    };
  });

  if (resolved.kind === 'nothing') {
    return nothingToAffirm();
  }

  return deliverAll({
    deliver,
    stepId: 'send-enrolled',
    label: 'Registered reply',
    bodies: formatSmsEnrolled({
      decisionName: resolved.name,
      termLabel: resolved.termLabel,
      budget: resolved.budget,
      slug: line?.instanceId === resolved.instanceId ? null : resolved.slug,
      locale: account.locale,
    }),
    message: 'enrolled',
  });
};

// Free text is an address while a registration waits for one, and proposal
// codes otherwise. On a decision line, codes win over a registration that
// belongs to another decision, so one unfinished registration elsewhere never
// swallows a vote here.
export const freeText: SmsCommandHandler = async (context) => {
  const { step, account, line, deliver } = context;
  const address = context.body?.trim();

  if (!address) {
    return sendSmsHelp(deliver, line !== null, account.locale);
  }

  const languagePick = parseSmsLanguageSelection(address);
  if (languagePick !== null) {
    // The saved result stays an object so a run resumed across a deploy can
    // still read the locale from this step's earlier { applied, locale } shape.
    const { locale } = await step.run('apply-language-selection', async () => ({
      locale: await setUserLocale({
        authUserId: account.authUserId,
        locale: languagePick,
      }),
    }));
    const failed = await deliver(
      'send-language-confirmation',
      'Language confirmation',
      formatSmsLanguageConfirmation(locale),
    );
    return failed ?? { message: 'language set' };
  }

  const codes = parseProposalCodes(address);

  if (codes) {
    const outcome = await pickByCodes(context, codes);
    return outcome.kind === 'awaiting_address'
      ? resolveAddress(context, address, outcome)
      : outcome.result;
  }

  const resolved =
    context.prepared?.command === 'free-text'
      ? context.prepared.data
      : await step.run('resolve-free-text-context', () =>
          resolveSmsFreeTextGate(context, null),
        );

  if (resolved.kind !== 'awaiting_address') {
    return sendSmsHelp(deliver, line !== null, account.locale);
  }

  return resolveAddress(context, address, resolved);
};

const resolveAddress = async (
  context: SmsCommandContext,
  address: string,
  pending: { instanceId: string; name: string; attestation: string },
): Promise<SmsCommandResult> => {
  const { step, account, deliver, geocode } = context;

  const resolution = await step.run('resolve-address', () =>
    resolveVoterAddress({
      processInstanceId: pending.instanceId,
      authUserId: account.authUserId,
      address,
      geocode,
    }),
  );

  switch (resolution.status) {
    case 'not_found':
      return deliverAll({
        deliver,
        stepId: 'send-address-not-found',
        label: 'Address not found reply',
        bodies: formatSmsAddressNotFound(account.locale),
        message: 'address not found',
      });
    case 'lookup_failed':
      return deliverAll({
        deliver,
        stepId: 'send-address-lookup-failed',
        label: 'Address lookup failed reply',
        bodies: formatSmsAddressLookupFailed(account.locale),
        message: 'address lookup failed',
      });
    case 'outside':
      return deliverAll({
        deliver,
        stepId: 'send-address-outside',
        label: 'Address outside reply',
        bodies: formatSmsAddressOutside({
          decisionName: pending.name,
          locale: account.locale,
        }),
        message: 'address outside',
      });
    case 'resolved':
      return deliverAll({
        deliver,
        stepId: 'send-attestation',
        label: 'Attestation reply',
        bodies: formatSmsAddressResolved({
          termLabel: resolution.boundary?.name ?? null,
          decisionName: pending.name,
          attestation: pending.attestation,
          locale: account.locale,
        }),
        message: 'address resolved',
      });
  }
};

export const sendSmsHelp = (
  deliver: SmsDeliver,
  onLine: boolean,
  locale: SupportedLocale,
): Promise<SmsCommandResult> =>
  deliverAll({ deliver, ...composeSmsHelpReply(onLine, locale) });

export const proposals: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const slug = context.argument ?? context.line?.slug;

  if (!slug) {
    return deliverAll({
      deliver,
      stepId: 'send-proposals-needs-decision',
      label: 'Proposals needs a decision',
      bodies: [formatSmsProposalsNeedsDecision(account.locale)],
      message: 'proposals needs a decision',
    });
  }

  const resolved =
    context.prepared?.command === 'proposals'
      ? context.prepared.data
      : await step.run('resolve-ballot-page', () =>
          resolveSmsBallotPage(context, slug),
        );

  return deliverComposed(
    context,
    composeSmsBallotPageReply(
      resolved,
      { argument: context.argument, slug },
      context.line,
      account.locale,
    ),
  );
};

const refuseBallotRead = (
  context: SmsCommandContext,
  refusal: SmsBallotRefusal,
  instanceId: string,
): Promise<SmsCommandResult> =>
  deliverAll({
    deliver: context.deliver,
    ...composeSmsBallotRefusalReply(
      refusal,
      instanceId,
      context.line,
      context.account.locale,
    ),
  });

export const more: SmsCommandHandler = async (context) => {
  const { step } = context;

  const resolved =
    context.prepared?.command === 'more'
      ? context.prepared.data
      : await step.run('resolve-next-ballot-page', () =>
          resolveSmsNextBallotPage(context),
        );

  return deliverComposed(
    context,
    composeSmsNextPageReply(resolved, context.line, context.account.locale),
  );
};

export const info: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const code =
    context.argument && isProposalCode(context.argument)
      ? Number(context.argument)
      : null;

  if (code === null) {
    return deliverAll({
      deliver,
      stepId: 'send-info-needs-code',
      label: 'Info needs a code',
      bodies: [formatSmsInfoNeedsCode(account.locale)],
      message: 'info needs a code',
    });
  }

  const resolved =
    context.prepared?.command === 'info'
      ? context.prepared.data
      : await step.run('resolve-proposal-info', () =>
          resolveSmsProposalInfo(context, code),
        );

  return deliverAll({
    deliver,
    ...composeSmsProposalInfoReply(
      resolved,
      code,
      context.line,
      account.locale,
    ),
  });
};

const formatMoney = (
  summary: SmsBallotSummary,
  amount: number | null,
): string | null =>
  summary.unit && amount !== null
    ? formatUnitAmount({ amount, unit: summary.unit })
    : null;

const sendBallotCastGuard = (
  { account, deliver, line }: SmsCommandContext,
  instanceId: string,
): Promise<SmsCommandResult> =>
  deliverAll({
    deliver,
    ...composeSmsBallotCastGuardReply(instanceId, line, account.locale),
  });

const sendBallotNeedsDecision = (
  deliver: SmsDeliver,
  locale: SupportedLocale,
): Promise<SmsCommandResult> =>
  deliverAll({ deliver, ...composeSmsBallotNeedsDecisionReply(locale) });

const translatePickResults = async (
  value: Awaited<ReturnType<typeof addSmsBallotPicks>>,
  locale: SupportedLocale,
): Promise<Awaited<ReturnType<typeof addSmsBallotPicks>>> => {
  const titles = await translateSmsProposalTitles({
    proposals: value.results.flatMap((result) =>
      'pick' in result ? [result.pick] : [],
    ),
    locale,
  });
  return {
    ...value,
    results: value.results.map((result) =>
      'pick' in result
        ? {
            ...result,
            pick: {
              ...result.pick,
              title: titles[result.pick.id] ?? result.pick.title,
            },
          }
        : result,
    ),
  };
};

const translatePickChange = async <T extends { change: SmsPickChange }>(
  value: T,
  locale: SupportedLocale,
): Promise<T> => {
  const { change } = value;
  if (!('pick' in change)) {
    return value;
  }
  const titles = await translateSmsProposalTitles({
    proposals: [change.pick],
    locale,
  });
  return {
    ...value,
    change: {
      ...change,
      pick: {
        ...change.pick,
        title: titles[change.pick.id] ?? change.pick.title,
      },
    },
  };
};

type PickOutcome =
  | { kind: 'done'; result: SmsCommandResult }
  | {
      kind: 'awaiting_address';
      instanceId: string;
      name: string;
      attestation: string;
    };

// One step resolves the registration gate, the ballot guards and the pick
// mutation together: every extra step is one more Inngest re-invocation
// between the member's text and the reply. The mutation is transactional,
// so a retry of this step re-runs the reads and the insert as one unit,
// exactly as a retry of the former separate mutation step did.
const pickByCodes = async (
  context: SmsCommandContext,
  codes: number[],
): Promise<PickOutcome> => {
  const { step, account, deliver, line } = context;

  const resolved = await step.run('apply-picks', async () => {
    const gate = await resolveSmsFreeTextGate(context, codes);
    if (gate.kind === 'awaiting_address') {
      return {
        ...gate,
        attestation: await translateSmsAttestation({
          instanceId: gate.instanceId,
          attestation: gate.attestation,
          locale: account.locale,
        }),
      };
    }
    if (gate.kind !== 'none') {
      return gate;
    }
    const target = await findSmsBallotTarget(context);
    if (target.kind !== 'ready') {
      return target;
    }
    const { instanceId } = target;
    const decision = await swallowUnreadable(() =>
      describeEnrolmentDecision({
        instanceId,
        authUserId: account.authUserId,
      }),
    );
    if (!decision) {
      return { kind: 'unavailable' as const };
    }
    if (!decision.votingOpen) {
      return { kind: 'closed' as const, name: decision.name };
    }
    if (decision.enrolment) {
      const enrolment = await findVoterEnrolment({
        processInstanceId: instanceId,
        authUserId: account.authUserId,
      });
      if (!isVoterEnrolled(enrolment)) {
        return {
          kind: 'register_first' as const,
          instanceId,
          name: decision.name,
          slug: decision.slug,
        };
      }
    }
    const picked = await readSmsBallot({
      authUserId: account.authUserId,
      instanceId,
      fn: () =>
        addSmsBallotPicks({
          authUserId: account.authUserId,
          instanceId,
          codes,
          phoneNumberId: context.line?.id,
        }),
    });
    if (!picked.ok) {
      return { kind: 'refused' as const, refusal: picked, instanceId };
    }
    const unknownSlug = picked.value.results.some((r) => r.status === 'unknown')
      ? await findSmsBrowseSlugHint(context, instanceId)
      : null;
    return {
      kind: 'picked' as const,
      instanceId,
      picked: await translatePickResults(picked.value, account.locale),
      unknownSlug,
    };
  });

  const done = async (
    result: Promise<SmsCommandResult>,
  ): Promise<PickOutcome> => ({ kind: 'done', result: await result });

  switch (resolved.kind) {
    case 'awaiting_address':
      return resolved;
    case 'help':
      return done(sendSmsHelp(deliver, line !== null, account.locale));
    case 'needs_decision':
      return done(sendBallotNeedsDecision(deliver, account.locale));
    case 'cast':
      return done(sendBallotCastGuard(context, resolved.instanceId));
    case 'unavailable':
      return done(
        deliverAll({
          deliver,
          stepId: 'send-ballot-unavailable',
          label: 'Ballot unavailable reply',
          bodies: [formatSmsBallotUnavailable(account.locale)],
          message: 'decision not found',
        }),
      );
    case 'closed':
      return done(
        deliverAll({
          deliver,
          stepId: 'send-voting-closed',
          label: 'Voting closed reply',
          bodies: formatSmsVotingClosed({
            decisionName: resolved.name,
            locale: account.locale,
          }),
          message: 'voting closed',
        }),
      );
    case 'register_first':
      return done(
        deliverAll({
          deliver,
          stepId: 'send-register-first',
          label: 'Register first reply',
          bodies: [
            formatSmsRegisterFirst({
              decisionName: resolved.name,
              slug:
                line?.instanceId === resolved.instanceId ? null : resolved.slug,
              locale: account.locale,
            }),
          ],
          message: 'register first',
        }),
      );
    case 'refused':
      return done(
        refuseBallotRead(context, resolved.refusal, resolved.instanceId),
      );
    case 'picked':
      return done(sendPicksReply(context, resolved));
  }
};

const sendPicksReply = async (
  { account, deliver }: SmsCommandContext,
  {
    picked,
    unknownSlug,
  }: {
    picked: Awaited<ReturnType<typeof addSmsBallotPicks>>;
    unknownSlug: string | null;
  },
): Promise<SmsCommandResult> => {
  const { results, summary, hadPicks } = picked;
  const added = results.flatMap((r) => (r.status === 'added' ? [r] : []));
  const lines = [
    ...(added.length > 0
      ? formatSmsPicksAdded({
          picks: added.map(({ position, pick }) => ({
            position,
            code: pick.code,
            title: pick.title,
            cost: formatMoney(summary, pick.cost),
          })),
          remaining: formatMoney(summary, summary.remaining),
          firstPick: !hadPicks,
          locale: account.locale,
        })
      : []),
    ...results.flatMap((r) => {
      switch (r.status) {
        case 'added':
          return [];
        case 'over_budget':
          return formatSmsPickOverBudget({
            title: r.pick.title,
            cost: formatMoney(summary, r.pick.cost) ?? '',
            remaining: formatMoney(summary, r.remaining) ?? '',
            locale: account.locale,
          });
        case 'duplicate':
          return formatSmsPickDuplicate({
            title: r.pick.title,
            position: r.position,
            locale: account.locale,
          });
        case 'limit_reached':
          return formatSmsPickLimitReached({
            title: r.pick.title,
            limit: r.limit,
            locale: account.locale,
          });
        case 'unknown':
          return formatSmsProposalNotOnBallot({
            code: r.code,
            slug: unknownSlug,
            locale: account.locale,
          });
      }
    }),
  ];
  const message =
    added.length > 0
      ? 'picks added'
      : results.some((r) => r.status === 'over_budget')
        ? 'pick over budget'
        : results.some((r) => r.status === 'limit_reached')
          ? 'pick limit reached'
          : results.some((r) => r.status === 'duplicate')
            ? 'pick repeated'
            : 'proposal not on ballot';

  return deliverAll({
    deliver,
    stepId: 'send-picks',
    label: 'Picks reply',
    bodies: lines,
    message,
  });
};

const sendBallot = async (
  context: SmsCommandContext,
  review: boolean,
): Promise<SmsCommandResult> => {
  const { step, account, deliver } = context;

  const resolved =
    context.prepared?.command === 'ballot-summary'
      ? context.prepared.data
      : await step.run('resolve-ballot-summary', () =>
          resolveSmsBallotSummary(context),
        );

  return deliverAll({
    deliver,
    ...composeSmsBallotSummaryReply(
      resolved,
      review,
      context.line,
      account.locale,
    ),
  });
};

export const list: SmsCommandHandler = (context) => sendBallot(context, false);

export const done: SmsCommandHandler = (context) => sendBallot(context, true);

export const remove: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const code =
    context.argument && isProposalCode(context.argument)
      ? Number(context.argument)
      : null;

  if (code === null) {
    return deliverAll({
      deliver,
      stepId: 'send-remove-usage',
      label: 'Remove usage',
      bodies: [formatSmsRemoveUsage(account.locale)],
      message: 'remove needs a code',
    });
  }

  const resolved = await step.run('remove-ballot-pick', async () => {
    const target = await findSmsBallotTarget(context);
    if (target.kind !== 'ready') {
      return target;
    }
    const { instanceId } = target;
    const removed = await readSmsBallot({
      authUserId: account.authUserId,
      instanceId,
      fn: () =>
        removeSmsBallotPick({
          authUserId: account.authUserId,
          instanceId,
          code,
        }),
    });
    return removed.ok
      ? {
          kind: 'removed' as const,
          value: await translatePickChange(removed.value, account.locale),
        }
      : { kind: 'refused' as const, refusal: removed, instanceId };
  });

  switch (resolved.kind) {
    case 'needs_decision':
      return sendBallotNeedsDecision(deliver, account.locale);
    case 'cast':
      return sendBallotCastGuard(context, resolved.instanceId);
    case 'refused':
      return refuseBallotRead(context, resolved.refusal, resolved.instanceId);
    case 'removed':
      break;
  }

  const { change, summary } = resolved.value;

  return change.status === 'not_on_ballot'
    ? deliverAll({
        deliver,
        stepId: 'send-not-on-ballot',
        label: 'Not on ballot reply',
        bodies: [formatSmsNotOnYourBallot({ code, locale: account.locale })],
        message: 'pick not on ballot',
      })
    : deliverAll({
        deliver,
        stepId: 'send-pick-removed',
        label: 'Pick removed reply',
        bodies: [
          formatSmsPickRemoved({
            title: change.pick.title,
            remaining: formatMoney(summary, summary.remaining),
            locale: account.locale,
          }),
        ],
        message: 'pick removed',
      });
};

export const move: SmsCommandHandler = async (context) => {
  const { step, account, deliver } = context;
  const [codeText, positionText, ...rest] = (context.argument ?? '')
    .split(/\s+/)
    .filter(Boolean);
  const code = codeText && isProposalCode(codeText) ? Number(codeText) : null;
  const position =
    positionText && /^\d{1,3}$/.test(positionText)
      ? Number(positionText)
      : null;

  if (code === null || position === null || position < 1 || rest.length > 0) {
    return deliverAll({
      deliver,
      stepId: 'send-move-usage',
      label: 'Move usage',
      bodies: [formatSmsMoveUsage(account.locale)],
      message: 'move needs a code and a position',
    });
  }

  const resolved = await step.run('move-ballot-pick', async () => {
    const target = await findSmsBallotTarget(context);
    if (target.kind !== 'ready') {
      return target;
    }
    const { instanceId } = target;
    const moved = await readSmsBallot({
      authUserId: account.authUserId,
      instanceId,
      fn: () =>
        moveSmsBallotPick({
          authUserId: account.authUserId,
          instanceId,
          code,
          position,
        }),
    });
    return moved.ok
      ? {
          kind: 'moved' as const,
          value: await translatePickChange(moved.value, account.locale),
        }
      : { kind: 'refused' as const, refusal: moved, instanceId };
  });

  switch (resolved.kind) {
    case 'needs_decision':
      return sendBallotNeedsDecision(deliver, account.locale);
    case 'cast':
      return sendBallotCastGuard(context, resolved.instanceId);
    case 'refused':
      return refuseBallotRead(context, resolved.refusal, resolved.instanceId);
    case 'moved':
      break;
  }

  const { change } = resolved.value;

  return change.status === 'not_on_ballot'
    ? deliverAll({
        deliver,
        stepId: 'send-not-on-ballot',
        label: 'Not on ballot reply',
        bodies: [formatSmsNotOnYourBallot({ code, locale: account.locale })],
        message: 'pick not on ballot',
      })
    : deliverAll({
        deliver,
        stepId: 'send-pick-moved',
        label: 'Pick moved reply',
        bodies: [
          formatSmsPickMoved({
            title: change.pick.title,
            position: change.position,
            locale: account.locale,
          }),
        ],
        message: 'pick moved',
      });
};

export const submit: SmsCommandHandler = async (context) => {
  const { step, account, deliver, line } = context;

  // One step finds the ballot, submits it and runs the follow-ups. The
  // follow-ups run on a retry too: a run that stopped after submitVote
  // committed comes back as already_submitted with the same submission id,
  // the event id keeps Inngest from firing twice for one ballot, and the
  // draft delete repeats without effect.
  const resolved = await step.run('submit-ballot', async () => {
    const instanceId = await findSmsBallotInstance(context);
    if (!instanceId) {
      return { kind: 'needs_decision' as const };
    }
    const submission = await submitSmsBallot({
      authUserId: account.authUserId,
      instanceId,
    });
    const finishSubmission = async (voteSubmissionId: string) => {
      await inngest.send({
        id: `vote-submitted-${voteSubmissionId}`,
        name: Events.voteSubmitted.name,
        data: { voteSubmissionId, processInstanceId: instanceId },
      });
      await deleteBallotDraft({ authUserId: account.authUserId, instanceId });
    };
    switch (submission.status) {
      case 'submitted': {
        await finishSubmission(submission.voteSubmissionId);
        // Captured inside the step to spare a boundary. Only the run that
        // cast the ballot lands here (a duplicate SUBMIT comes back as
        // already_submitted), and the dedupe uuid keeps the count at one
        // per ballot when the step itself retries.
        // The cast ballot can belong to another decision than the line: a
        // browse by slug retargets findBallotInstance. The slug therefore
        // comes from the submitted instance, not from the line.
        const decision =
          line?.instanceId === instanceId
            ? (line.slug ?? null)
            : ((
                await swallowUnreadable(() =>
                  describeEnrolmentDecision({
                    instanceId,
                    authUserId: account.authUserId,
                  }),
                )
              )?.slug ?? null);
        await trackSmsEvent({
          distinctId: account.authUserId,
          event: 'sms_vote_recorded',
          properties: {
            keyword: 'submit',
            decision,
            decision_instance_id: instanceId,
          },
          dedupeKey: `${submission.voteSubmissionId}:sms_vote_recorded`,
        });
        return { kind: 'submitted' as const, instanceId };
      }
      case 'already_submitted': {
        const draft = await findBallotDraft({
          processInstanceId: instanceId,
          authUserId: account.authUserId,
        });
        if (draft) {
          await finishSubmission(submission.voteSubmissionId);
        }
        return { kind: 'already_submitted' as const, instanceId };
      }
      case 'empty':
        return {
          kind: 'empty' as const,
          slug: await findSmsBrowseSlugHint(context, instanceId),
        };
      case 'unavailable':
        return { kind: 'unavailable' as const };
      case 'not_enrolled': {
        const decision = await swallowUnreadable(() =>
          describeEnrolmentDecision({
            instanceId,
            authUserId: account.authUserId,
          }),
        );
        return decision
          ? {
              kind: 'register_first' as const,
              instanceId,
              name: decision.name,
              slug: decision.slug,
            }
          : { kind: 'unavailable' as const };
      }
      case 'outside_scope':
        return { kind: 'outside_scope' as const };
      case 'refused':
        return { kind: 'refused' as const, reason: submission.reason };
    }
  });

  switch (resolved.kind) {
    case 'needs_decision':
      return sendBallotNeedsDecision(deliver, account.locale);
    case 'submitted':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-submitted',
        label: 'Ballot submitted reply',
        bodies: [
          formatSmsBallotSubmitted({
            onLine: line?.instanceId === resolved.instanceId,
            locale: account.locale,
          }),
        ],
        message: 'ballot submitted',
      });
    case 'already_submitted':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-already-in',
        label: 'Ballot already in reply',
        bodies: [
          formatSmsBallotAlreadySubmitted({
            onLine: line?.instanceId === resolved.instanceId,
            locale: account.locale,
          }),
        ],
        message: 'ballot already submitted',
      });
    case 'empty':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-empty',
        label: 'Ballot empty reply',
        bodies: [
          formatSmsBallotEmptySubmit({
            slug: resolved.slug,
            locale: account.locale,
          }),
        ],
        message: 'ballot empty',
      });
    case 'unavailable':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-unavailable',
        label: 'Ballot unavailable reply',
        bodies: [formatSmsBallotUnavailable(account.locale)],
        message: 'decision not found',
      });
    case 'register_first':
      return deliverAll({
        deliver,
        stepId: 'send-register-first',
        label: 'Register first reply',
        bodies: [
          formatSmsRegisterFirst({
            decisionName: resolved.name,
            slug:
              line?.instanceId === resolved.instanceId ? null : resolved.slug,
            locale: account.locale,
          }),
        ],
        message: 'register first',
      });
    case 'outside_scope':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-outside-scope',
        label: 'Ballot outside scope reply',
        bodies: [formatSmsBallotOutsideScope(account.locale)],
        message: 'ballot outside scope',
      });
    case 'refused':
      return deliverAll({
        deliver,
        stepId: 'send-ballot-refused',
        label: 'Ballot refused reply',
        bodies: [
          formatSmsBallotRefused({
            reason: resolved.reason,
            locale: account.locale,
          }),
        ],
        message: 'ballot refused',
      });
  }
};
