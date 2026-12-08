import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText, splitSmsBody } from './text';

const SMS_PROPOSAL_TITLE_LENGTH = 80;
const SMS_PROPOSAL_SUMMARY_LENGTH = 1200;

const COPY: Record<
  SmsCopyLocale,
  {
    emptyBallot: string;
    moreFooter: string;
    noSummary: string;
    agreeFooter: string;
    heading: string;
    addFooter: (code: number) => string;
  }
> = {
  en: {
    emptyBallot:
      'No proposals are on the ballot yet. Text SHOW to see your decisions.',
    moreFooter: 'Text MORE for the next page.',
    noSummary: 'No summary.',
    agreeFooter: 'Reply AGREE to affirm.',
    heading: 'Proposals:',
    addFooter: (code) => `Text ${code} to add it to your ballot.`,
  },
  es: {
    emptyBallot:
      'Todavia no hay propuestas en la boleta. Envia SHOW para ver tus decisiones.',
    moreFooter: 'Envia MORE para la siguiente pagina.',
    noSummary: 'Sin resumen.',
    agreeFooter: 'Responde AGREE para confirmar.',
    heading: 'Propuestas:',
    addFooter: (code) => `Envia ${code} para agregarla a tu boleta.`,
  },
};

const withCost = (text: string, cost: string | null): string =>
  cost ? `${text} (${cost})` : text;

export const formatSmsProposalPage = ({
  items,
  hasMore,
  heading,
  footer,
  locale,
}: {
  items: ReadonlyArray<{ code: number; title: string; cost: string | null }>;
  hasMore: boolean;
  heading?: string;
  footer?: string;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  if (items.length === 0) {
    return [copy.emptyBallot];
  }

  return splitSmsBody({
    heading: heading ?? copy.heading,
    lines: items.map(({ code, title, cost }) =>
      withCost(
        `${code} ${clipSmsText(title, SMS_PROPOSAL_TITLE_LENGTH)}`,
        cost,
      ),
    ),
    footer: footer ?? (hasMore ? copy.moreFooter : undefined),
  });
};

export const formatSmsProposalInfo = ({
  code,
  title,
  cost,
  summary,
  locale,
}: {
  code: number;
  title: string;
  cost: string | null;
  summary: string | null;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  return splitSmsBody({
    heading: withCost(
      `${code} "${clipSmsText(title, SMS_PROPOSAL_TITLE_LENGTH)}"`,
      cost,
    ),
    lines: [
      summary
        ? clipSmsText(summary, SMS_PROPOSAL_SUMMARY_LENGTH)
        : copy.noSummary,
    ],
    footer: copy.addFooter(code),
  });
};

export const formatSmsAttestation = ({
  text,
  locale,
}: {
  text: string;
  locale: SupportedLocale;
}): string[] =>
  splitSmsBody({ lines: [text, COPY[toSmsCopyLocale(locale)].agreeFooter] });
