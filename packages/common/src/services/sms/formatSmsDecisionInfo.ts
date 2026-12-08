import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';
import { clipSmsText } from './text';

const SMS_DECISION_LINE_LENGTH = 160;
const SMS_DECISION_NAME_MIN_LENGTH = 20;

const COPY: Record<
  SmsCopyLocale,
  {
    noPhase: string;
    phase: (name: string) => string;
    votingOpen: string;
    votingClosed: string;
    proposals: (count: number) => string;
    hint: (slug: string) => string;
  }
> = {
  en: {
    noPhase: 'no phase open,',
    phase: (name) => `${name} phase,`,
    votingOpen: 'voting open,',
    votingClosed: 'voting closed,',
    proposals: (count) => `${count} proposal${count === 1 ? '' : 's'}.`,
    hint: (slug) =>
      `Text VOTE ${slug} to register, or PROPOSALS ${slug} to browse.`,
  },
  es: {
    noPhase: 'sin fase abierta,',
    phase: (name) => `fase ${name},`,
    votingOpen: 'votacion abierta,',
    votingClosed: 'votacion cerrada,',
    proposals: (count) => `${count} propuesta${count === 1 ? '' : 's'}.`,
    hint: (slug) =>
      `Envia VOTE ${slug} para registrarte, o PROPOSALS ${slug} para explorar.`,
  },
};

const NOT_FOUND: Record<
  SmsCopyLocale,
  { plain: string; named: (slug: string) => string }
> = {
  en: {
    plain: 'No decision was found. Text SHOW to list your decisions.',
    named: (slug) =>
      `No decision named "${slug}" was found. Text SHOW to list your decisions.`,
  },
  es: {
    plain:
      'No se encontro ninguna decision. Envia SHOW para ver tus decisiones.',
    named: (slug) =>
      `No se encontro ninguna decision llamada "${slug}". Envia SHOW para ver tus decisiones.`,
  },
};

export const formatSmsDecisionNotFound = ({
  echoedSlug,
  locale,
}: {
  echoedSlug: string | null;
  locale: SupportedLocale;
}): string => {
  const copy = NOT_FOUND[toSmsCopyLocale(locale)];
  return echoedSlug === null ? copy.plain : copy.named(echoedSlug);
};

export const formatSmsDecisionInfo = ({
  name,
  slug,
  phaseName,
  votingOpen,
  proposalCount,
  locale,
}: {
  name: string;
  slug: string;
  phaseName: string | null;
  votingOpen: boolean;
  proposalCount: number;
  locale: SupportedLocale;
}): string => {
  const copy = COPY[toSmsCopyLocale(locale)];
  const tail = [
    phaseName === null ? copy.noPhase : copy.phase(phaseName),
    votingOpen ? copy.votingOpen : copy.votingClosed,
    copy.proposals(proposalCount),
  ].join(' ');
  const fixed = ` (${slug}): ${tail}`;
  const nameRoom = Math.max(
    SMS_DECISION_NAME_MIN_LENGTH,
    SMS_DECISION_LINE_LENGTH - fixed.length,
  );
  const infoLine = `${clipSmsText(name, nameRoom)} (${slug}): ${tail}`;

  return votingOpen ? `${infoLine}\n${copy.hint(slug)}` : infoLine;
};
