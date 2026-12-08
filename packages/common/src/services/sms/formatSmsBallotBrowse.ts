import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText } from './text';

const SMS_DECISION_NAME_LENGTH = 80;

export const SMS_BALLOT_PAGE_SIZE = 5;

const COPY: Record<
  SmsCopyLocale,
  {
    browseMoreFooter: string;
    browseLastFooter: string;
    browseStart: string;
    browseEnd: string;
    proposalsNeedsDecision: string;
    infoNeedsCode: string;
    infoNeedsDecision: string;
    nextPage: (count: number) => string;
    firstPage: (scope: string, total: number, count: number) => string;
    unavailable: string;
    registerFirst: (name: string, slug?: string | null) => string;
    notOnBallot: (code: number, slug?: string | null) => string;
  }
> = {
  en: {
    browseMoreFooter: `Text a proposal's number to add it to your ballot. Reply MORE for the next ${SMS_BALLOT_PAGE_SIZE}, or INFO and a number for details.`,
    browseLastFooter:
      "Text a proposal's number to add it to your ballot, or INFO and a number for details.",
    browseStart: 'Text PROPOSALS to start browsing.',
    browseEnd:
      "That was the last page. Text a proposal's number to add it, or PROPOSALS to start again.",
    proposalsNeedsDecision:
      'Text PROPOSALS and a decision name, for example PROPOSALS columbus.',
    infoNeedsCode: 'Text INFO and a proposal number, for example INFO 214.',
    infoNeedsDecision: 'Text PROPOSALS first so INFO knows which decision.',
    nextPage: (count) => `Next ${count}:`,
    firstPage: (scope, total, count) =>
      `${scope} has ${total} ${total === 1 ? 'proposal' : 'proposals'}. First ${count}:`,
    unavailable:
      'That decision is not available to you. Text SHOW to list your decisions.',
    registerFirst: (name, slug) =>
      `Text VOTE${slug ? ` ${slug}` : ''} to register for ${name} before browsing its proposals.`,
    notOnBallot: (code, slug) =>
      `No proposal with number ${code} is on your ballot. Text PROPOSALS${slug ? ` ${slug}` : ''} to browse the ballot.`,
  },
  es: {
    browseMoreFooter: `Envia el numero de una propuesta para agregarla a tu boleta. Responde MORE para las siguientes ${SMS_BALLOT_PAGE_SIZE}, o INFO y un numero para detalles.`,
    browseLastFooter:
      'Envia el numero de una propuesta para agregarla a tu boleta, o INFO y un numero para detalles.',
    browseStart: 'Envia PROPOSALS para empezar a explorar.',
    browseEnd:
      'Esa fue la ultima pagina. Envia el numero de una propuesta para agregarla, o PROPOSALS para empezar de nuevo.',
    proposalsNeedsDecision:
      'Envia PROPOSALS y el nombre de una decision, por ejemplo PROPOSALS columbus.',
    infoNeedsCode:
      'Envia INFO y el numero de una propuesta, por ejemplo INFO 214.',
    infoNeedsDecision:
      'Envia PROPOSALS primero para que INFO sepa de que decision.',
    nextPage: (count) => `Siguientes ${count}:`,
    firstPage: (scope, total, count) =>
      `${scope} tiene ${total} propuesta${total === 1 ? '' : 's'}. Primeras ${count}:`,
    unavailable:
      'Esa decision no esta disponible para ti. Envia SHOW para ver tus decisiones.',
    registerFirst: (name, slug) =>
      `Envia VOTE${slug ? ` ${slug}` : ''} para registrarte en ${name} antes de explorar sus propuestas.`,
    notOnBallot: (code, slug) =>
      `Ninguna propuesta con el numero ${code} esta en tu boleta. Envia PROPOSALS${slug ? ` ${slug}` : ''} para explorar la boleta.`,
  },
};

const copyFor = (locale: SupportedLocale) => COPY[toSmsCopyLocale(locale)];

export const formatSmsBrowseMoreFooter = (locale: SupportedLocale): string =>
  copyFor(locale).browseMoreFooter;
export const formatSmsBrowseLastFooter = (locale: SupportedLocale): string =>
  copyFor(locale).browseLastFooter;
export const formatSmsBrowseStart = (locale: SupportedLocale): string =>
  copyFor(locale).browseStart;
export const formatSmsBrowseEnd = (locale: SupportedLocale): string =>
  copyFor(locale).browseEnd;
export const formatSmsProposalsNeedsDecision = (
  locale: SupportedLocale,
): string => copyFor(locale).proposalsNeedsDecision;
export const formatSmsInfoNeedsCode = (locale: SupportedLocale): string =>
  copyFor(locale).infoNeedsCode;
export const formatSmsInfoNeedsDecision = (locale: SupportedLocale): string =>
  copyFor(locale).infoNeedsDecision;
export const formatSmsBallotUnavailable = (locale: SupportedLocale): string =>
  copyFor(locale).unavailable;

export const formatSmsBallotPageHeading = ({
  scope,
  total,
  count,
  continued,
  locale,
}: {
  scope: string;
  total: number;
  count: number;
  continued: boolean;
  locale: SupportedLocale;
}): string => {
  const copy = copyFor(locale);
  return continued ? copy.nextPage(count) : copy.firstPage(scope, total, count);
};

export const formatSmsBallotScope = ({
  termLabel,
  decisionName,
}: {
  termLabel: string | null;
  decisionName: string;
}): string => termLabel ?? clipSmsText(decisionName, SMS_DECISION_NAME_LENGTH);

export const formatSmsRegisterFirst = ({
  decisionName,
  slug,
  locale,
}: {
  decisionName: string;
  slug?: string | null;
  locale: SupportedLocale;
}): string =>
  copyFor(locale).registerFirst(
    clipSmsText(decisionName, SMS_DECISION_NAME_LENGTH),
    slug,
  );

export const formatSmsProposalNotOnBallot = ({
  code,
  slug,
  locale,
}: {
  code: number;
  slug?: string | null;
  locale: SupportedLocale;
}): string => copyFor(locale).notOnBallot(code, slug);
