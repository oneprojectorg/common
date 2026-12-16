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
  fr: {
    emptyBallot:
      "Aucune proposition n'est encore sur le bulletin. Envoyez SHOW pour voir vos décisions.",
    moreFooter: 'Envoyez MORE pour la page suivante.',
    noSummary: 'Pas de résumé.',
    agreeFooter: 'Répondez AGREE pour confirmer.',
    heading: 'Propositions :',
    addFooter: (code) => `Envoyez ${code} pour l'ajouter à votre bulletin.`,
  },
  pt: {
    emptyBallot:
      'Ainda não há propostas na cédula. Envie SHOW para ver suas decisões.',
    moreFooter: 'Envie MORE para a próxima página.',
    noSummary: 'Sem resumo.',
    agreeFooter: 'Responda AGREE para confirmar.',
    heading: 'Propostas:',
    addFooter: (code) => `Envie ${code} para adicioná-la à sua cédula.`,
  },
  ar: {
    emptyBallot: 'لا توجد مقترحات في ورقة الاقتراع بعد. أرسل SHOW لرؤية قراراتك.',
    moreFooter: 'أرسل MORE للصفحة التالية.',
    noSummary: 'لا يوجد ملخص.',
    agreeFooter: 'أرسل AGREE للتأكيد.',
    heading: 'المقترحات:',
    addFooter: (code) => `أرسل ${code} لإضافته إلى ورقة اقتراعك.`,
  },
  bn: {
    emptyBallot: 'ব্যালটে এখনও কোনো প্রস্তাব নেই। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান।',
    moreFooter: 'পরের পাতার জন্য MORE পাঠান।',
    noSummary: 'কোনো সারাংশ নেই।',
    agreeFooter: 'নিশ্চিত করতে AGREE লিখে উত্তর দিন।',
    heading: 'প্রস্তাবসমূহ:',
    addFooter: (code) => `আপনার ব্যালটে যোগ করতে ${code} পাঠান।`,
  },
  so: {
    emptyBallot:
      "Weli ma jiraan soo jeedimo ku jira warqadda codbixinta. U dir SHOW si aad u aragto go'aannadaada.",
    moreFooter: 'U dir MORE bogga xiga.',
    noSummary: 'Soo koobid ma jirto.',
    agreeFooter: 'Ku jawaab AGREE si aad u xaqiijiso.',
    heading: 'Soo jeedimaha:',
    addFooter: (code) =>
      `U dir ${code} si aad ugu darto warqaddaada codbixinta.`,
  },
  hu: {
    emptyBallot:
      'Még nincs javaslat a szavazólapon. A döntései megtekintéséhez küldje a SHOW szót.',
    moreFooter: 'A következő oldalhoz küldje a MORE szót.',
    noSummary: 'Nincs összefoglaló.',
    agreeFooter: 'Megerősítéshez válaszoljon AGREE szóval.',
    heading: 'Javaslatok:',
    addFooter: (code) => `A szavazólapra vételhez küldje: ${code}.`,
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
