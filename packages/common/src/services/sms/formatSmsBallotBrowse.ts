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
  fr: {
    browseMoreFooter: `Envoyez le numéro d'une proposition pour l'ajouter à votre bulletin. Répondez MORE pour les ${SMS_BALLOT_PAGE_SIZE} suivantes, ou INFO et un numéro pour les détails.`,
    browseLastFooter:
      "Envoyez le numéro d'une proposition pour l'ajouter à votre bulletin, ou INFO et un numéro pour les détails.",
    browseStart: 'Envoyez PROPOSALS pour commencer à parcourir.',
    browseEnd:
      "C'était la dernière page. Envoyez le numéro d'une proposition pour l'ajouter, ou PROPOSALS pour recommencer.",
    proposalsNeedsDecision:
      "Envoyez PROPOSALS et le nom d'une décision, par exemple PROPOSALS columbus.",
    infoNeedsCode:
      'Envoyez INFO et un numéro de proposition, par exemple INFO 214.',
    infoNeedsDecision:
      "Envoyez d'abord PROPOSALS pour qu'INFO sache de quelle décision il s'agit.",
    nextPage: (count) => `${count} suivantes :`,
    firstPage: (scope, total, count) =>
      `${scope} a ${total} proposition${total <= 1 ? '' : 's'}. Les ${count} premières :`,
    unavailable:
      'Cette décision ne vous est pas accessible. Envoyez SHOW pour voir vos décisions.',
    registerFirst: (name, slug) =>
      `Envoyez VOTE${slug ? ` ${slug}` : ''} pour vous inscrire à ${name} avant de parcourir ses propositions.`,
    notOnBallot: (code, slug) =>
      `Aucune proposition numéro ${code} n'est sur votre bulletin. Envoyez PROPOSALS${slug ? ` ${slug}` : ''} pour parcourir le bulletin.`,
  },
  pt: {
    browseMoreFooter: `Envie o número de uma proposta para adicioná-la à sua cédula. Responda MORE para as próximas ${SMS_BALLOT_PAGE_SIZE}, ou INFO e um número para detalhes.`,
    browseLastFooter:
      'Envie o número de uma proposta para adicioná-la à sua cédula, ou INFO e um número para detalhes.',
    browseStart: 'Envie PROPOSALS para começar a ver as propostas.',
    browseEnd:
      'Essa foi a última página. Envie o número de uma proposta para adicioná-la, ou PROPOSALS para recomeçar.',
    proposalsNeedsDecision:
      'Envie PROPOSALS e o nome de uma decisão, por exemplo PROPOSALS columbus.',
    infoNeedsCode:
      'Envie INFO e o número de uma proposta, por exemplo INFO 214.',
    infoNeedsDecision:
      'Envie PROPOSALS primeiro para que INFO saiba qual é a decisão.',
    nextPage: (count) => `Próximas ${count}:`,
    firstPage: (scope, total, count) =>
      `${scope} tem ${total} proposta${total === 1 ? '' : 's'}. Primeiras ${count}:`,
    unavailable:
      'Essa decisão não está disponível para você. Envie SHOW para ver suas decisões.',
    registerFirst: (name, slug) =>
      `Envie VOTE${slug ? ` ${slug}` : ''} para se inscrever em ${name} antes de ver as propostas.`,
    notOnBallot: (code, slug) =>
      `Nenhuma proposta com o número ${code} está na sua cédula. Envie PROPOSALS${slug ? ` ${slug}` : ''} para ver a cédula.`,
  },
  ar: {
    browseMoreFooter: `أرسل رقم المقترح لإضافته إلى ورقة اقتراعك. أرسل MORE لرؤية ${SMS_BALLOT_PAGE_SIZE} أخرى، أو INFO ورقمًا للتفاصيل.`,
    browseLastFooter:
      'أرسل رقم المقترح لإضافته إلى ورقة اقتراعك، أو INFO ورقمًا للتفاصيل.',
    browseStart: 'أرسل PROPOSALS لبدء التصفح.',
    browseEnd:
      'كانت هذه الصفحة الأخيرة. أرسل رقم المقترح لإضافته، أو PROPOSALS للبدء من جديد.',
    proposalsNeedsDecision:
      'أرسل PROPOSALS واسم القرار، مثلًا PROPOSALS columbus.',
    infoNeedsCode: 'أرسل INFO ورقم المقترح، مثلًا INFO 214.',
    infoNeedsDecision: 'أرسل PROPOSALS أولًا ليعرف INFO أي قرار تقصد.',
    nextPage: (count) => `التالية (${count}):`,
    firstPage: (scope, total, count) =>
      `عدد المقترحات في ${scope}: ${total}. أول ${count}:`,
    unavailable: 'هذا القرار غير متاح لك. أرسل SHOW لرؤية قراراتك.',
    registerFirst: (name, slug) =>
      `أرسل VOTE${slug ? ` ${slug}` : ''} للتسجيل في ${name} قبل تصفح مقترحاته.`,
    notOnBallot: (code, slug) =>
      `لا يوجد مقترح برقم ${code} في ورقة اقتراعك. أرسل PROPOSALS${slug ? ` ${slug}` : ''} لتصفح ورقة الاقتراع.`,
  },
  bn: {
    browseMoreFooter: `ব্যালটে যোগ করতে একটি প্রস্তাবের নম্বর পাঠান। পরের ${SMS_BALLOT_PAGE_SIZE}টির জন্য MORE, অথবা বিস্তারিত জানতে INFO এবং একটি নম্বর পাঠান।`,
    browseLastFooter:
      'ব্যালটে যোগ করতে একটি প্রস্তাবের নম্বর পাঠান, অথবা বিস্তারিত জানতে INFO এবং একটি নম্বর পাঠান।',
    browseStart: 'দেখা শুরু করতে PROPOSALS পাঠান।',
    browseEnd:
      'এটাই শেষ পাতা ছিল। যোগ করতে একটি প্রস্তাবের নম্বর পাঠান, অথবা আবার শুরু করতে PROPOSALS পাঠান।',
    proposalsNeedsDecision:
      'PROPOSALS এবং একটি সিদ্ধান্তের নাম পাঠান, যেমন PROPOSALS columbus।',
    infoNeedsCode: 'INFO এবং একটি প্রস্তাবের নম্বর পাঠান, যেমন INFO 214।',
    infoNeedsDecision: 'আগে PROPOSALS পাঠান, যাতে INFO বুঝতে পারে কোন সিদ্ধান্ত।',
    nextPage: (count) => `পরের ${count}টি:`,
    firstPage: (scope, total, count) =>
      `${scope}-এ ${total}টি প্রস্তাব আছে। প্রথম ${count}টি:`,
    unavailable:
      'এই সিদ্ধান্তটি আপনার জন্য উপলব্ধ নয়। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান।',
    registerFirst: (name, slug) =>
      `প্রস্তাবগুলো দেখার আগে ${name}-এ নিবন্ধন করতে VOTE${slug ? ` ${slug}` : ''} পাঠান।`,
    notOnBallot: (code, slug) =>
      `${code} নম্বরের কোনো প্রস্তাব আপনার ব্যালটে নেই। ব্যালট দেখতে PROPOSALS${slug ? ` ${slug}` : ''} পাঠান।`,
  },
  so: {
    browseMoreFooter: `U dir lambarka soo jeedin si aad ugu darto warqaddaada codbixinta. Ku jawaab MORE ${SMS_BALLOT_PAGE_SIZE}-ta xigta, ama INFO iyo lambar faahfaahin.`,
    browseLastFooter:
      'U dir lambarka soo jeedin si aad ugu darto warqaddaada codbixinta, ama INFO iyo lambar faahfaahin.',
    browseStart: 'U dir PROPOSALS si aad u bilowdo eegista.',
    browseEnd:
      'Kani wuxuu ahaa boggii ugu dambeeyay. U dir lambarka soo jeedin si aad ugu darto, ama PROPOSALS si aad dib ugu bilowdo.',
    proposalsNeedsDecision:
      "U dir PROPOSALS iyo magaca go'aan, tusaale PROPOSALS columbus.",
    infoNeedsCode: 'U dir INFO iyo lambarka soo jeedin, tusaale INFO 214.',
    infoNeedsDecision: "Marka hore u dir PROPOSALS si INFO u ogaado go'aanka.",
    nextPage: (count) => `${count}-ta xigta:`,
    firstPage: (scope, total, count) =>
      `${scope} waxay leedahay ${total} soo jeedin. ${count}-ta ugu horreysa:`,
    unavailable:
      "Go'aankaas laguuma heli karo. U dir SHOW si aad u aragto go'aannadaada.",
    registerFirst: (name, slug) =>
      `U dir VOTE${slug ? ` ${slug}` : ''} si aad isugu diiwaan geliso ${name} ka hor intaadan eegin soo jeedimaheeda.`,
    notOnBallot: (code, slug) =>
      `Ma jiro soo jeedin lambarkeedu yahay ${code} oo ku jirta warqaddaada. U dir PROPOSALS${slug ? ` ${slug}` : ''} si aad u eegto warqadda codbixinta.`,
  },
  hu: {
    browseMoreFooter:
      'A javaslat felvételéhez küldje el a számát. További javaslatok: MORE. Részletek: INFO és egy szám.',
    browseLastFooter:
      'A javaslat felvételéhez küldje el a számát. Részletek: INFO és egy szám.',
    browseStart: 'A böngészés indításához küldje a PROPOSALS szót.',
    browseEnd:
      'Ez volt az utolsó oldal. Egy javaslat felvételéhez küldje el a számát, újrakezdéshez a PROPOSALS szót.',
    proposalsNeedsDecision:
      'Küldje a PROPOSALS szót és egy döntés nevét, például PROPOSALS columbus.',
    infoNeedsCode:
      'Küldje az INFO szót és egy javaslat számát, például INFO 214.',
    infoNeedsDecision:
      'Először küldje a PROPOSALS szót, hogy az INFO tudja, melyik döntésről van szó.',
    nextPage: (count) => `Következő ${count}:`,
    firstPage: (scope, total, count) =>
      `${scope}: ${total} javaslat. Az első ${count}:`,
    unavailable:
      'Ez a döntés nem érhető el Önnek. A döntései megtekintéséhez küldje a SHOW szót.',
    registerFirst: (name, slug) =>
      `A javaslatok böngészése előtt regisztráljon itt: ${name}. Küldje: VOTE${slug ? ` ${slug}` : ''}.`,
    notOnBallot: (code, slug) =>
      `Nincs ${code} számú javaslat a szavazólapján. A szavazólap böngészéséhez küldje: PROPOSALS${slug ? ` ${slug}` : ''}.`,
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
