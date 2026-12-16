import type { SmsKeyword } from '@op/core/sms';

import {
  clipSmsText,
  formatSmsBallot,
  formatSmsBallotAlreadySubmitted,
  formatSmsBallotNeedsDecision,
  formatSmsBallotPageHeading,
  formatSmsBallotScope,
  formatSmsBallotUnavailable,
  formatSmsBrowseEnd,
  formatSmsBrowseLastFooter,
  formatSmsBrowseMoreFooter,
  formatSmsBrowseStart,
  formatSmsCommandList,
  formatSmsDecisionInfo,
  formatSmsDecisionList,
  formatSmsDecisionNotFound,
  formatSmsHelp,
  formatSmsInfoNeedsDecision,
  formatSmsProposalInfo,
  formatSmsProposalNotOnBallot,
  formatSmsProposalPage,
  formatSmsRegisterFirst,
  formatSmsVotingClosed,
  isProposalCode,
} from '../../sms';
import type { SupportedLocale } from '../../translation/locales';
import { formatUnitAmount } from '../fieldUnit';
import type {
  SmsBallotRefusal,
  SmsChatLine,
  SmsPrepared,
  resolveSmsBallotPage,
  resolveSmsBallotSummary,
  resolveSmsNextBallotPage,
  resolveSmsProposalInfo,
  resolveSmsShow,
} from './prepareSmsCommand';
import type { SmsBallotSummary } from './smsBallot';
import type { SmsBallotPage } from './smsBallotBrowse';

const SMS_SLUG_LENGTH = 100;

export interface SmsComposedCursor {
  stepId: string;
  instanceId: string;
  pageCursor: number | null;
}

// One reply, composed once: the SMS pipeline delivers the bodies through
// its send steps, the Twilio webhook returns them as TwiML messages.
export interface SmsComposedReply {
  stepId: string;
  label: string;
  bodies: string[];
  message: string;
  count?: number;
  cursor?: SmsComposedCursor;
}

export const composeSmsNotFoundReply = (
  echoedSlug: string | null,
  locale: SupportedLocale,
): SmsComposedReply => ({
  stepId: 'send-not-found-reply',
  label: 'Not-found reply',
  bodies: [
    formatSmsDecisionNotFound({
      echoedSlug:
        echoedSlug === null ? null : clipSmsText(echoedSlug, SMS_SLUG_LENGTH),
      locale,
    }),
  ],
  message: 'decision not found',
});

export const composeSmsHelpReply = (
  onLine: boolean,
  locale: SupportedLocale,
): SmsComposedReply => ({
  stepId: 'send-help-reply',
  label: 'Help reply',
  bodies: [formatSmsHelp({ onLine, locale })],
  message: 'help sent',
});

export const composeSmsCommandListReply = (
  locale: SupportedLocale,
): SmsComposedReply => ({
  stepId: 'send-command-list',
  label: 'Command list reply',
  bodies: [formatSmsCommandList(locale)],
  message: 'command list sent',
});

export const composeSmsBallotRefusalReply = (
  refusal: SmsBallotRefusal,
  instanceId: string,
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => {
  if (refusal.reason === 'unpriced') {
    return {
      stepId: 'send-ballot-unpriced',
      label: 'Ballot unpriced reply',
      bodies: [refusal.message],
      message: 'ballot unpriced',
    };
  }
  if (refusal.reason === 'unavailable' || !refusal.decision) {
    return {
      stepId: 'send-ballot-unavailable',
      label: 'Ballot unavailable reply',
      bodies: [formatSmsBallotUnavailable(locale)],
      message: 'decision not found',
    };
  }
  const { decision } = refusal;
  return refusal.reason === 'closed'
    ? {
        stepId: 'send-voting-closed',
        label: 'Voting closed reply',
        bodies: formatSmsVotingClosed({ decisionName: decision.name, locale }),
        message: 'voting closed',
      }
    : {
        stepId: 'send-register-first',
        label: 'Register first reply',
        bodies: [
          formatSmsRegisterFirst({
            decisionName: decision.name,
            slug: line?.instanceId === instanceId ? null : decision.slug,
            locale,
          }),
        ],
        message: 'register first',
      };
};

export const composeSmsBallotNeedsDecisionReply = (
  locale: SupportedLocale,
): SmsComposedReply => ({
  stepId: 'send-ballot-needs-decision',
  label: 'Ballot needs a decision',
  bodies: [formatSmsBallotNeedsDecision(locale)],
  message: 'ballot needs a decision',
});

export const composeSmsBallotCastGuardReply = (
  instanceId: string,
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => ({
  stepId: 'send-ballot-cast-guard',
  label: 'Ballot already in reply',
  bodies: [
    formatSmsBallotAlreadySubmitted({
      onLine: line?.instanceId === instanceId,
      locale,
    }),
  ],
  message: 'ballot already submitted',
});

const formatMoney = (
  summary: SmsBallotSummary,
  amount: number | null,
): string | null =>
  summary.unit && amount !== null
    ? formatUnitAmount({ amount, unit: summary.unit })
    : null;

const composeBallotPage = (
  page: SmsBallotPage,
  kind: 'first' | 'next',
  instanceId: string,
  locale: SupportedLocale,
): SmsComposedReply => {
  const cursor = {
    stepId: `save-page-cursor-${kind}`,
    instanceId,
    pageCursor: page.nextCursor,
  };
  if (page.items.length === 0) {
    return kind === 'first'
      ? {
          stepId: 'send-ballot-page',
          label: 'Ballot page',
          bodies: formatSmsProposalPage({ items: [], hasMore: false, locale }),
          message: 'ballot empty',
          cursor,
        }
      : {
          stepId: 'send-browse-ended',
          label: 'Browse ended reply',
          bodies: [formatSmsBrowseEnd(locale)],
          message: 'browse ended',
          cursor,
        };
  }
  const hasMore = page.nextCursor !== null;
  return {
    stepId: 'send-ballot-page',
    label: 'Ballot page',
    bodies: formatSmsProposalPage({
      items: page.items,
      hasMore,
      heading: formatSmsBallotPageHeading({
        scope: formatSmsBallotScope(page),
        total: page.total,
        count: page.items.length,
        continued: kind === 'next',
        locale,
      }),
      footer: hasMore
        ? formatSmsBrowseMoreFooter(locale)
        : formatSmsBrowseLastFooter(locale),
      locale,
    }),
    message: kind === 'first' ? 'ballot page sent' : 'next ballot page sent',
    cursor,
  };
};

export const composeSmsShowReply = (
  data: Awaited<ReturnType<typeof resolveSmsShow>>,
  locale: SupportedLocale,
): SmsComposedReply => {
  switch (data.mode) {
    case 'not_found':
      return composeSmsNotFoundReply(data.echoedSlug, locale);
    case 'decision':
      return {
        stepId: 'send-decision-reply',
        label: 'Decision reply',
        bodies: [formatSmsDecisionInfo({ ...data.decision, locale })],
        message: 'decision sent',
      };
    case 'list':
      return {
        stepId: 'send-decision-list',
        label: 'Decision list',
        bodies: formatSmsDecisionList({ decisions: data.decisions, locale }),
        message: 'decisions sent',
        count: data.decisions.length,
      };
  }
};

export const composeSmsBallotSummaryReply = (
  data: Awaited<ReturnType<typeof resolveSmsBallotSummary>>,
  review: boolean,
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => {
  if (data.kind === 'needs_decision') {
    return composeSmsBallotNeedsDecisionReply(locale);
  }
  if (data.kind === 'cast') {
    return composeSmsBallotCastGuardReply(data.instanceId, line, locale);
  }
  if (!data.read.ok) {
    return composeSmsBallotRefusalReply(
      data.read,
      data.instanceId,
      line,
      locale,
    );
  }
  const summary = data.read.value;
  return {
    stepId: 'send-ballot',
    label: review ? 'Ballot review' : 'Ballot list',
    bodies: formatSmsBallot({
      scope: formatSmsBallotScope(summary),
      picks: summary.picks.map((pick, index) => ({
        position: index + 1,
        code: pick.code,
        title: pick.title,
        cost: formatMoney(summary, pick.cost),
      })),
      allocated: formatMoney(summary, summary.allocated),
      unspent: formatMoney(summary, summary.remaining),
      review,
      ranked: summary.ranked,
      locale,
    }),
    message: review ? 'ballot reviewed' : 'ballot sent',
  };
};

export const composeSmsBallotPageReply = (
  data: Awaited<ReturnType<typeof resolveSmsBallotPage>>,
  { argument, slug }: { argument: string | null; slug: string | null },
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => {
  switch (data.kind) {
    case 'not_found':
      return composeSmsNotFoundReply(slug, locale);
    case 'closed':
      return {
        stepId: 'send-voting-closed',
        label: 'Voting closed reply',
        bodies: formatSmsVotingClosed({ decisionName: data.name, locale }),
        message: 'voting closed',
      };
    case 'register_first':
      return {
        stepId: 'send-register-first',
        label: 'Register first reply',
        bodies: [
          formatSmsRegisterFirst({
            decisionName: data.name,
            slug: argument,
            locale,
          }),
        ],
        message: 'register first',
      };
    case 'page':
      return data.page.ok
        ? composeBallotPage(data.page.value, 'first', data.instanceId, locale)
        : composeSmsBallotRefusalReply(
            data.page,
            data.instanceId,
            line,
            locale,
          );
  }
};

export const composeSmsNextPageReply = (
  data: Awaited<ReturnType<typeof resolveSmsNextBallotPage>>,
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => {
  if (data.kind === 'not_started') {
    return {
      stepId: 'send-browse-start',
      label: 'Browse start reply',
      bodies: [formatSmsBrowseStart(locale)],
      message: 'browse not started',
    };
  }
  return data.page.ok
    ? composeBallotPage(data.page.value, 'next', data.instanceId, locale)
    : composeSmsBallotRefusalReply(data.page, data.instanceId, line, locale);
};

export const composeSmsProposalInfoReply = (
  data: Awaited<ReturnType<typeof resolveSmsProposalInfo>>,
  code: number,
  line: SmsChatLine | null,
  locale: SupportedLocale,
): SmsComposedReply => {
  switch (data.kind) {
    case 'needs_decision':
      return {
        stepId: 'send-info-needs-decision',
        label: 'Info needs a decision',
        bodies: [formatSmsInfoNeedsDecision(locale)],
        message: 'info needs a decision',
      };
    case 'refused':
      return composeSmsBallotRefusalReply(
        data.read,
        data.instanceId,
        line,
        locale,
      );
    case 'miss':
      return {
        stepId: 'send-proposal-not-on-ballot',
        label: 'Proposal not on ballot reply',
        bodies: [
          formatSmsProposalNotOnBallot({ code, slug: data.slug, locale }),
        ],
        message: 'proposal not on ballot',
      };
    case 'proposal':
      return {
        stepId: 'send-proposal-info',
        label: 'Proposal info',
        bodies: formatSmsProposalInfo({ ...data.proposal, locale }),
        message: 'proposal info sent',
      };
  }
};

// null means the command cannot be answered from its prepared reads alone:
// a free text that resolves an address mutates, so it stays in the pipeline.
export const composeSmsCommandReply = ({
  keyword,
  argument,
  line,
  prepared,
  locale,
}: {
  keyword: SmsKeyword | null;
  argument: string | null;
  line: SmsChatLine | null;
  prepared: SmsPrepared;
  locale: SupportedLocale;
}): SmsComposedReply | null => {
  switch (prepared.command) {
    case 'show':
      return composeSmsShowReply(prepared.data, locale);
    case 'ballot-summary':
      return composeSmsBallotSummaryReply(
        prepared.data,
        keyword === 'done',
        line,
        locale,
      );
    case 'proposals':
      return composeSmsBallotPageReply(
        prepared.data,
        { argument, slug: argument ?? line?.slug ?? null },
        line,
        locale,
      );
    case 'more':
      return composeSmsNextPageReply(prepared.data, line, locale);
    case 'info': {
      const code =
        argument && isProposalCode(argument) ? Number(argument) : null;
      return code === null
        ? null
        : composeSmsProposalInfoReply(prepared.data, code, line, locale);
    }
    case 'free-text':
      return prepared.data.kind === 'awaiting_address'
        ? null
        : composeSmsHelpReply(line !== null, locale);
  }
};
