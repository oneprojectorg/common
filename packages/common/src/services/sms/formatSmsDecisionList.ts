import type { SmsDecisionListItem } from '../decision/sms/listSmsDecisions';
import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText, splitSmsBody } from './text';

const MAX_LISTED_DECISIONS = 10;
const SMS_LIST_NAME_LENGTH = 80;

const COPY: Record<
  SmsCopyLocale,
  {
    empty: string;
    heading: string;
    votingOpen: string;
    more: (count: number) => string;
  }
> = {
  en: {
    empty: 'You are not a participant in any decision yet.',
    heading: 'Your decisions:',
    votingOpen: ' (voting open)',
    more: (count) => `and ${count} more`,
  },
  es: {
    empty: 'Todavia no participas en ninguna decision.',
    heading: 'Tus decisiones:',
    votingOpen: ' (votacion abierta)',
    more: (count) => `y ${count} mas`,
  },
};

export const formatSmsDecisionList = ({
  decisions,
  locale,
}: {
  decisions: ReadonlyArray<SmsDecisionListItem>;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  if (decisions.length === 0) {
    return [copy.empty];
  }

  const listed = decisions.slice(0, MAX_LISTED_DECISIONS);
  const remaining = decisions.length - listed.length;

  return splitSmsBody({
    heading: copy.heading,
    lines: listed.map(
      ({ name, slug, votingOpen }) =>
        `${clipSmsText(name, SMS_LIST_NAME_LENGTH)}${votingOpen ? copy.votingOpen : ''} - SHOW ${slug}`,
    ),
    footer: remaining > 0 ? copy.more(remaining) : undefined,
  });
};
