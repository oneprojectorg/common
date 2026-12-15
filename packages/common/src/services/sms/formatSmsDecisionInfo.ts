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
  fr: {
    noPhase: 'aucune phase ouverte,',
    phase: (name) => `phase ${name},`,
    votingOpen: 'vote ouvert,',
    votingClosed: 'vote fermé,',
    proposals: (count) => `${count} proposition${count <= 1 ? '' : 's'}.`,
    hint: (slug) =>
      `Envoyez VOTE ${slug} pour vous inscrire, ou PROPOSALS ${slug} pour parcourir.`,
  },
  pt: {
    noPhase: 'nenhuma fase aberta,',
    phase: (name) => `fase ${name},`,
    votingOpen: 'votação aberta,',
    votingClosed: 'votação encerrada,',
    proposals: (count) => `${count} proposta${count === 1 ? '' : 's'}.`,
    hint: (slug) =>
      `Envie VOTE ${slug} para se inscrever, ou PROPOSALS ${slug} para ver as propostas.`,
  },
  ar: {
    noPhase: 'لا توجد مرحلة مفتوحة،',
    phase: (name) => `مرحلة ${name}،`,
    votingOpen: 'التصويت مفتوح،',
    votingClosed: 'التصويت مغلق،',
    proposals: (count) => `عدد المقترحات: ${count}.`,
    hint: (slug) => `أرسل VOTE ${slug} للتسجيل، أو PROPOSALS ${slug} للتصفح.`,
  },
  bn: {
    noPhase: 'কোনো পর্ব খোলা নেই,',
    phase: (name) => `${name} পর্ব,`,
    votingOpen: 'ভোট চলছে,',
    votingClosed: 'ভোট বন্ধ,',
    proposals: (count) => `${count}টি প্রস্তাব।`,
    hint: (slug) =>
      `নিবন্ধন করতে VOTE ${slug} পাঠান, অথবা দেখতে PROPOSALS ${slug} পাঠান।`,
  },
  so: {
    noPhase: 'ma jiro weji furan,',
    phase: (name) => `wejiga ${name},`,
    votingOpen: 'codbixintu way furan tahay,',
    votingClosed: 'codbixintu way xiran tahay,',
    proposals: (count) => `${count} soo jeedin.`,
    hint: (slug) =>
      `U dir VOTE ${slug} si aad isu diiwaan geliso, ama PROPOSALS ${slug} si aad u eegto.`,
  },
  hu: {
    noPhase: 'nincs nyitott szakasz,',
    phase: (name) => `${name} szakasz,`,
    votingOpen: 'szavazás nyitva,',
    votingClosed: 'szavazás lezárva,',
    proposals: (count) => `${count} javaslat.`,
    hint: (slug) => `Regisztráció: VOTE ${slug}. Böngészés: PROPOSALS ${slug}.`,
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
  fr: {
    plain: 'Aucune décision trouvée. Envoyez SHOW pour voir vos décisions.',
    named: (slug) =>
      `Aucune décision nommée "${slug}" trouvée. Envoyez SHOW pour voir vos décisions.`,
  },
  pt: {
    plain: 'Nenhuma decisão encontrada. Envie SHOW para ver suas decisões.',
    named: (slug) =>
      `Nenhuma decisão chamada "${slug}" foi encontrada. Envie SHOW para ver suas decisões.`,
  },
  ar: {
    plain: 'لم يتم العثور على أي قرار. أرسل SHOW لرؤية قراراتك.',
    named: (slug) =>
      `لم يتم العثور على قرار باسم "${slug}". أرسل SHOW لرؤية قراراتك.`,
  },
  bn: {
    plain: 'কোনো সিদ্ধান্ত পাওয়া যায়নি। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান।',
    named: (slug) =>
      `"${slug}" নামে কোনো সিদ্ধান্ত পাওয়া যায়নি। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান।`,
  },
  so: {
    plain: "Go'aan lama helin. U dir SHOW si aad u aragto go'aannadaada.",
    named: (slug) =>
      `Go'aan la yiraahdo "${slug}" lama helin. U dir SHOW si aad u aragto go'aannadaada.`,
  },
  hu: {
    plain:
      'Nem található döntés. Küldje a SHOW szót a döntései megtekintéséhez.',
    named: (slug) =>
      `Nem található "${slug}" nevű döntés. Küldje a SHOW szót a döntései megtekintéséhez.`,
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
