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
  fr: {
    empty: 'Vous ne participez encore à aucune décision.',
    heading: 'Vos décisions :',
    votingOpen: ' (vote ouvert)',
    more: (count) => `et ${count} de plus`,
  },
  pt: {
    empty: 'Você ainda não participa de nenhuma decisão.',
    heading: 'Suas decisões:',
    votingOpen: ' (votação aberta)',
    more: (count) => `e mais ${count}`,
  },
  ar: {
    empty: 'أنت لا تشارك في أي قرار بعد.',
    heading: 'قراراتك:',
    votingOpen: ' (التصويت مفتوح)',
    more: (count) => `و${count} أخرى`,
  },
  bn: {
    empty: 'আপনি এখনও কোনো সিদ্ধান্তে অংশ নিচ্ছেন না।',
    heading: 'আপনার সিদ্ধান্তসমূহ:',
    votingOpen: ' (ভোট চলছে)',
    more: (count) => `এবং আরও ${count}টি`,
  },
  so: {
    empty: "Weli kuma jirtid wax go'aan ah.",
    heading: "Go'aannadaada:",
    votingOpen: ' (codbixintu way furan tahay)',
    more: (count) => `iyo ${count} kale`,
  },
  hu: {
    empty: 'Még egyetlen döntésben sem vesz részt.',
    heading: 'Az Ön döntései:',
    votingOpen: ' (szavazás nyitva)',
    more: (count) => `és még ${count}`,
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
