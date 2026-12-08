import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText, splitSmsBody } from './text';

const SMS_DECISION_NAME_LENGTH = 80;
const SMS_TERM_LABEL_LENGTH = 80;

// Decision names stay unquoted: next to the quoted attestation, a second
// quoted string reads as part of it.
const named = (name: string): string =>
  clipSmsText(name, SMS_DECISION_NAME_LENGTH);

const COPY: Record<
  SmsCopyLocale,
  {
    browseHint: (slug?: string | null) => string;
    welcome: (name: string) => string;
    welcomeSteps: string;
    welcomeAsk: string;
    thatIs: (term: string) => string;
    addressFound: string;
    agreePrompt: (name: string) => string;
    addressNotFound: string;
    addressLookupFailed: string;
    addressOutside: (name: string) => string;
    enrolledBudget: (budget: string, scope: string) => string;
    enrolledPlain: (name: string) => string;
    nothingToAffirm: string;
    noEnrolmentNeeded: (name: string, hint: string) => string;
    votingClosed: (name: string) => string;
    voteNeedsDecision: string;
  }
> = {
  en: {
    browseHint: (slug) =>
      `Text PROPOSALS${slug ? ` ${slug}` : ''} to browse the ballot.`,
    welcome: (name) => `Welcome to ${name}.`,
    welcomeSteps:
      'Two quick steps to register: your address, then a short affirmation. No ID needed.',
    welcomeAsk: "What's your address?",
    thatIs: (term) => `That's ${term}.`,
    addressFound: 'Address found.',
    agreePrompt: (name) => `Reply AGREE to register for ${name}:`,
    addressNotFound:
      'That address was not found. Text it again with the street, city and ZIP.',
    addressLookupFailed:
      'The address lookup is not working right now. Text your address again in a few minutes.',
    addressOutside: (name) =>
      `That address is outside the districts of ${name}, so you cannot register for it. Text SHOW to see your other decisions.`,
    enrolledBudget: (budget, scope) =>
      `You're registered. You have ${budget} for ${scope} proposals.`,
    enrolledPlain: (name) => `You're registered to vote in ${name}.`,
    nothingToAffirm:
      'There is nothing to affirm. Text VOTE and a decision name to register.',
    noEnrolmentNeeded: (name, hint) =>
      `No registration is needed for ${name}. Voting is open. ${hint}`,
    votingClosed: (name) =>
      `Voting is not open for ${name}. Text SHOW to see your decisions.`,
    voteNeedsDecision:
      'Text VOTE and a decision name, for example VOTE columbus.',
  },
  es: {
    browseHint: (slug) =>
      `Envia PROPOSALS${slug ? ` ${slug}` : ''} para explorar la boleta.`,
    welcome: (name) => `Bienvenido a ${name}.`,
    welcomeSteps:
      'Dos pasos rapidos para registrarte: tu direccion y una breve declaracion. No se necesita identificacion.',
    welcomeAsk: 'Cual es tu direccion?',
    thatIs: (term) => `Eso es ${term}.`,
    addressFound: 'Direccion encontrada.',
    agreePrompt: (name) => `Responde AGREE para registrarte en ${name}:`,
    addressNotFound:
      'No encontramos esa direccion. Enviala de nuevo con calle, ciudad y codigo postal.',
    addressLookupFailed:
      'La busqueda de direcciones no funciona en este momento. Envia tu direccion de nuevo en unos minutos.',
    addressOutside: (name) =>
      `Esa direccion esta fuera de los distritos de ${name}, asi que no puedes registrarte. Envia SHOW para ver tus otras decisiones.`,
    enrolledBudget: (budget, scope) =>
      `Ya estas registrado. Tienes ${budget} para propuestas de ${scope}.`,
    enrolledPlain: (name) => `Ya estas registrado para votar en ${name}.`,
    nothingToAffirm:
      'No hay nada que confirmar. Envia VOTE y el nombre de una decision para registrarte.',
    noEnrolmentNeeded: (name, hint) =>
      `No se necesita registro para ${name}. La votacion esta abierta. ${hint}`,
    votingClosed: (name) =>
      `La votacion no esta abierta para ${name}. Envia SHOW para ver tus decisiones.`,
    voteNeedsDecision:
      'Envia VOTE y el nombre de una decision, por ejemplo VOTE columbus.',
  },
};

export const formatSmsEnrolmentWelcome = ({
  decisionName,
  locale,
}: {
  decisionName: string;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  return splitSmsBody({
    lines: [
      copy.welcome(named(decisionName)),
      copy.welcomeSteps,
      copy.welcomeAsk,
    ],
  });
};

export const formatSmsAddressResolved = ({
  termLabel,
  decisionName,
  attestation,
  locale,
}: {
  termLabel: string | null;
  decisionName: string;
  attestation: string;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  return splitSmsBody({
    lines: [
      termLabel
        ? copy.thatIs(clipSmsText(termLabel, SMS_TERM_LABEL_LENGTH))
        : copy.addressFound,
      copy.agreePrompt(named(decisionName)),
      `"${attestation}"`,
    ],
  });
};

export const formatSmsAddressNotFound = (locale: SupportedLocale): string[] => [
  COPY[toSmsCopyLocale(locale)].addressNotFound,
];

export const formatSmsAddressLookupFailed = (
  locale: SupportedLocale,
): string[] => [COPY[toSmsCopyLocale(locale)].addressLookupFailed];

export const formatSmsAddressOutside = ({
  decisionName,
  locale,
}: {
  decisionName: string;
  locale: SupportedLocale;
}): string[] =>
  splitSmsBody({
    lines: [COPY[toSmsCopyLocale(locale)].addressOutside(named(decisionName))],
  });

export const formatSmsEnrolled = ({
  decisionName,
  termLabel,
  budget,
  slug,
  locale,
}: {
  decisionName: string;
  termLabel: string | null;
  budget: string | null;
  slug?: string | null;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  const scope = termLabel
    ? clipSmsText(termLabel, SMS_TERM_LABEL_LENGTH)
    : named(decisionName);
  const confirmation = budget
    ? copy.enrolledBudget(budget, scope)
    : copy.enrolledPlain(named(decisionName));
  return splitSmsBody({
    lines: [`${confirmation} ${copy.browseHint(slug)}`],
  });
};

export const formatSmsNothingToAffirm = (locale: SupportedLocale): string[] => [
  COPY[toSmsCopyLocale(locale)].nothingToAffirm,
];

export const formatSmsNoEnrolmentNeeded = ({
  decisionName,
  slug,
  locale,
}: {
  decisionName: string;
  slug?: string | null;
  locale: SupportedLocale;
}): string[] => {
  const copy = COPY[toSmsCopyLocale(locale)];
  return splitSmsBody({
    lines: [copy.noEnrolmentNeeded(named(decisionName), copy.browseHint(slug))],
  });
};

export const formatSmsVotingClosed = ({
  decisionName,
  locale,
}: {
  decisionName: string;
  locale: SupportedLocale;
}): string[] =>
  splitSmsBody({
    lines: [COPY[toSmsCopyLocale(locale)].votingClosed(named(decisionName))],
  });

export const formatSmsVoteNeedsDecision = (locale: SupportedLocale): string =>
  COPY[toSmsCopyLocale(locale)].voteNeedsDecision;
