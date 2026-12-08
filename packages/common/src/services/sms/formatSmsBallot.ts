import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText, splitSmsBody } from './text';

const SMS_TITLE_LENGTH = 80;

const COPY: Record<
  SmsCopyLocale,
  {
    showHintOnLine: string;
    showHintOffLine: string;
    submitted: string;
    alreadySubmitted: string;
    emptySubmit: (slug?: string | null) => string;
    outsideScope: string;
    ballotEmpty: string;
    needsDecision: string;
    removeUsage: string;
    moveUsage: string;
    firstPickFooter: string;
    laterPickFooter: string;
    rankingNote: string;
    submitPrompt: string;
    listFooter: string;
    pick: (position: number, title: string) => string;
    left: (remaining: string) => string;
    overBudget: (title: string, cost: string, remaining: string) => string;
    overBudgetHint: string;
    duplicate: (title: string, position: number) => string;
    ballotHeading: (scope: string) => string;
    totals: (allocated: string, unspent: string) => string;
    removed: (title: string) => string;
    removedLeft: (title: string, remaining: string) => string;
    removedHint: string;
    moved: (title: string, position: number) => string;
    notOnYourBallot: (code: number) => string;
    refused: (reason: string) => string;
    limitReached: (title: string, limit: number) => string;
  }
> = {
  en: {
    showHintOnLine: "Text SHOW for this decision's status.",
    showHintOffLine: 'Text SHOW to see your other decisions.',
    submitted:
      'Congratulations - your ballot is in! One ballot per person, and your vote is never public.',
    alreadySubmitted: 'Your ballot is already in. One ballot per person.',
    emptySubmit: (slug) =>
      `Your ballot is empty. Text PROPOSALS${slug ? ` ${slug}` : ''} to browse, then a number to pick.`,
    outsideScope:
      'A pick is outside your district. Text LIST, then REMOVE its number.',
    ballotEmpty:
      'Your ballot is empty. Text a number from your guide, or PROPOSALS to browse.',
    needsDecision:
      'Text PROPOSALS and a decision name first, then pick by number.',
    removeUsage: 'Text REMOVE and a number, for example REMOVE 214.',
    moveUsage: 'Text MOVE, a number and a position, for example MOVE 214 1.',
    firstPickFooter:
      'To add another pick, text its number. Text PROPOSALS to browse, LIST to see your ballot, or DONE to review.',
    laterPickFooter:
      'Text another number, PROPOSALS to browse, or DONE to review.',
    rankingNote:
      "Your order is your ranking: if a pick can't be funded, your support moves to your next choice.",
    submitPrompt: 'Reply SUBMIT to cast your ballot.',
    listFooter: 'Text DONE to review, or a number to add.',
    pick: (position, title) => `Pick ${position}: ${title}`,
    left: (remaining) => `${remaining} left.`,
    overBudget: (title, cost, remaining) =>
      `${title} costs ${cost}. You have ${remaining} left.`,
    overBudgetHint:
      'Reply REMOVE plus a number to make room, or pick a smaller project.',
    duplicate: (title, position) =>
      `${title} is already pick ${position}. Text LIST to see your ballot.`,
    ballotHeading: (scope) => `Your ${scope} ballot:`,
    totals: (allocated, unspent) =>
      `${allocated} allocated, ${unspent} unspent.`,
    removed: (title) => `Removed ${title}.`,
    removedLeft: (title, remaining) => `Removed ${title}. ${remaining} left.`,
    removedHint: 'Text a number to add, or DONE to review.',
    moved: (title, position) =>
      `${title} is now pick ${position}. Text LIST to see the new order.`,
    notOnYourBallot: (code) =>
      `No pick with number ${code} is on your ballot. Text LIST to see your picks.`,
    refused: (reason) =>
      `Your ballot was not cast: ${reason}\nText DONE to review your ballot.`,
    limitReached: (title, limit) =>
      `${title} was not added: your ballot already holds the most picks allowed (${limit}). REMOVE one to add another.`,
  },
  es: {
    showHintOnLine: 'Envia SHOW para ver el estado de esta decision.',
    showHintOffLine: 'Envia SHOW para ver tus otras decisiones.',
    submitted:
      '¡Felicidades: tu boleta fue emitida! Una boleta por persona, y tu voto nunca es publico.',
    alreadySubmitted: 'Tu boleta ya fue emitida. Una boleta por persona.',
    emptySubmit: (slug) =>
      `Tu boleta esta vacia. Envia PROPOSALS${slug ? ` ${slug}` : ''} para explorar y luego un numero para elegir.`,
    outsideScope:
      'Una seleccion esta fuera de tu distrito. Envia LIST y luego REMOVE con su numero.',
    ballotEmpty:
      'Tu boleta esta vacia. Envia un numero de tu guia, o PROPOSALS para explorar.',
    needsDecision:
      'Envia PROPOSALS y el nombre de una decision primero, luego elige por numero.',
    removeUsage: 'Envia REMOVE y un numero, por ejemplo REMOVE 214.',
    moveUsage: 'Envia MOVE, un numero y una posicion, por ejemplo MOVE 214 1.',
    firstPickFooter:
      'Para agregar otra seleccion, envia su numero. Envia PROPOSALS para explorar, LIST para ver tu boleta, o DONE para revisar.',
    laterPickFooter:
      'Envia otro numero, PROPOSALS para explorar, o DONE para revisar.',
    rankingNote:
      'Tu orden es tu clasificacion: si una seleccion no puede financiarse, tu apoyo pasa a tu siguiente opcion.',
    submitPrompt: 'Responde SUBMIT para emitir tu boleta.',
    listFooter: 'Envia DONE para revisar, o un numero para agregar.',
    pick: (position, title) => `Seleccion ${position}: ${title}`,
    left: (remaining) => `Te quedan ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `${title} cuesta ${cost}. Te quedan ${remaining}.`,
    overBudgetHint:
      'Responde REMOVE y un numero para hacer espacio, o elige un proyecto mas pequeño.',
    duplicate: (title, position) =>
      `${title} ya es la seleccion ${position}. Envia LIST para ver tu boleta.`,
    ballotHeading: (scope) => `Tu boleta de ${scope}:`,
    totals: (allocated, unspent) =>
      `${allocated} asignado, ${unspent} sin gastar.`,
    removed: (title) => `Quitamos ${title}.`,
    removedLeft: (title, remaining) =>
      `Quitamos ${title}. Te quedan ${remaining}.`,
    removedHint: 'Envia un numero para agregar, o DONE para revisar.',
    moved: (title, position) =>
      `${title} ahora es la seleccion ${position}. Envia LIST para ver el nuevo orden.`,
    notOnYourBallot: (code) =>
      `Ninguna seleccion con el numero ${code} esta en tu boleta. Envia LIST para ver tus selecciones.`,
    refused: (reason) =>
      `Tu boleta no fue emitida: ${reason}\nEnvia DONE para revisar tu boleta.`,
    limitReached: (title, limit) =>
      `${title} no fue agregada: tu boleta ya tiene el maximo de selecciones (${limit}). Envia REMOVE para quitar una y agregar otra.`,
  },
};

const copyFor = (locale: SupportedLocale) => COPY[toSmsCopyLocale(locale)];

const showHint = (onLine: boolean, locale: SupportedLocale): string => {
  const copy = copyFor(locale);
  return onLine ? copy.showHintOnLine : copy.showHintOffLine;
};

export const formatSmsBallotSubmitted = ({
  onLine,
  locale,
}: {
  onLine: boolean;
  locale: SupportedLocale;
}): string => `${copyFor(locale).submitted} ${showHint(onLine, locale)}`;

export const formatSmsBallotAlreadySubmitted = ({
  onLine,
  locale,
}: {
  onLine: boolean;
  locale: SupportedLocale;
}): string => `${copyFor(locale).alreadySubmitted} ${showHint(onLine, locale)}`;

export const formatSmsBallotEmptySubmit = ({
  slug,
  locale,
}: {
  slug?: string | null;
  locale: SupportedLocale;
}): string => copyFor(locale).emptySubmit(slug);

export const formatSmsBallotOutsideScope = (locale: SupportedLocale): string =>
  copyFor(locale).outsideScope;
export const formatSmsBallotEmpty = (locale: SupportedLocale): string =>
  copyFor(locale).ballotEmpty;
export const formatSmsBallotNeedsDecision = (locale: SupportedLocale): string =>
  copyFor(locale).needsDecision;
export const formatSmsRemoveUsage = (locale: SupportedLocale): string =>
  copyFor(locale).removeUsage;
export const formatSmsMoveUsage = (locale: SupportedLocale): string =>
  copyFor(locale).moveUsage;

const quoted = (title: string): string =>
  `"${clipSmsText(title, SMS_TITLE_LENGTH)}"`;

const withCost = (text: string, cost: string | null): string =>
  cost ? `${text} (${cost})` : text;

export interface SmsFormattedPick {
  position: number;
  code: number | null;
  title: string;
  cost: string | null;
}

export const formatSmsPicksAdded = ({
  picks,
  remaining,
  firstPick,
  locale,
}: {
  picks: ReadonlyArray<SmsFormattedPick>;
  remaining: string | null;
  firstPick: boolean;
  locale: SupportedLocale;
}): string[] => {
  const copy = copyFor(locale);
  const sentences = picks.map(
    (pick) =>
      `${withCost(copy.pick(pick.position, quoted(pick.title)), pick.cost)}.`,
  );
  const left = remaining ? copy.left(remaining) : null;
  const tail = firstPick ? copy.firstPickFooter : copy.laterPickFooter;
  return splitSmsBody({
    lines: [...sentences, left, tail].filter(
      (line): line is string => line !== null,
    ),
  });
};

export const formatSmsPickOverBudget = ({
  title,
  cost,
  remaining,
  locale,
}: {
  title: string;
  cost: string;
  remaining: string;
  locale: SupportedLocale;
}): string[] => {
  const copy = copyFor(locale);
  return splitSmsBody({
    lines: [
      copy.overBudget(quoted(title), cost, remaining),
      copy.overBudgetHint,
    ],
  });
};

export const formatSmsPickDuplicate = ({
  title,
  position,
  locale,
}: {
  title: string;
  position: number;
  locale: SupportedLocale;
}): string => copyFor(locale).duplicate(quoted(title), position);

export const formatSmsBallot = ({
  scope,
  picks,
  allocated,
  unspent,
  review,
  ranked = true,
  locale,
}: {
  scope: string;
  picks: ReadonlyArray<SmsFormattedPick>;
  allocated: string | null;
  unspent: string | null;
  review: boolean;
  ranked?: boolean;
  locale: SupportedLocale;
}): string[] => {
  const copy = copyFor(locale);
  if (picks.length === 0) {
    return [copy.ballotEmpty];
  }
  const totals = allocated && unspent ? copy.totals(allocated, unspent) : null;
  return splitSmsBody({
    heading: copy.ballotHeading(scope),
    lines: [
      ...picks.map(
        (pick) =>
          `${pick.position}. ${pick.code === null ? '' : `${pick.code} `}${clipSmsText(pick.title, SMS_TITLE_LENGTH)}${pick.cost ? ` ${pick.cost}` : ''}.`,
      ),
      ...(totals ? [totals] : []),
      ...(review && ranked ? [copy.rankingNote] : []),
    ],
    footer: review ? copy.submitPrompt : copy.listFooter,
  });
};

export const formatSmsPickRemoved = ({
  title,
  remaining,
  locale,
}: {
  title: string;
  remaining: string | null;
  locale: SupportedLocale;
}): string => {
  const copy = copyFor(locale);
  const confirmation = remaining
    ? copy.removedLeft(quoted(title), remaining)
    : copy.removed(quoted(title));
  return `${confirmation} ${copy.removedHint}`;
};

export const formatSmsPickMoved = ({
  title,
  position,
  locale,
}: {
  title: string;
  position: number;
  locale: SupportedLocale;
}): string => copyFor(locale).moved(quoted(title), position);

export const formatSmsNotOnYourBallot = ({
  code,
  locale,
}: {
  code: number;
  locale: SupportedLocale;
}): string => copyFor(locale).notOnYourBallot(code);

export const formatSmsBallotRefused = ({
  reason,
  locale,
}: {
  reason: string;
  locale: SupportedLocale;
}): string => copyFor(locale).refused(reason);

export const formatSmsPickLimitReached = ({
  title,
  limit,
  locale,
}: {
  title: string;
  limit: number;
  locale: SupportedLocale;
}): string => copyFor(locale).limitReached(quoted(title), limit);
