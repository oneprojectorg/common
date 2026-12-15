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
  fr: {
    browseHint: (slug) =>
      `Envoyez PROPOSALS${slug ? ` ${slug}` : ''} pour parcourir le bulletin.`,
    welcome: (name) => `Bienvenue dans ${name}.`,
    welcomeSteps:
      "Deux étapes rapides pour vous inscrire : votre adresse, puis une courte déclaration. Aucune pièce d'identité nécessaire.",
    welcomeAsk: 'Quelle est votre adresse ?',
    thatIs: (term) => `C'est ${term}.`,
    addressFound: 'Adresse trouvée.',
    agreePrompt: (name) => `Répondez AGREE pour vous inscrire à ${name} :`,
    addressNotFound:
      'Adresse introuvable. Renvoyez-la avec la rue, la ville et le code postal.',
    addressLookupFailed:
      "La recherche d'adresse ne fonctionne pas pour le moment. Renvoyez votre adresse dans quelques minutes.",
    addressOutside: (name) =>
      `Cette adresse est en dehors des districts de ${name}, vous ne pouvez donc pas vous y inscrire. Envoyez SHOW pour voir vos autres décisions.`,
    enrolledBudget: (budget, scope) =>
      `Vous êtes inscrit. Vous disposez de ${budget} pour les propositions de ${scope}.`,
    enrolledPlain: (name) => `Vous êtes inscrit pour voter dans ${name}.`,
    nothingToAffirm:
      "Il n'y a rien à confirmer. Envoyez VOTE et le nom d'une décision pour vous inscrire.",
    noEnrolmentNeeded: (name, hint) =>
      `Aucune inscription n'est nécessaire pour ${name}. Le vote est ouvert. ${hint}`,
    votingClosed: (name) =>
      `Le vote n'est pas ouvert pour ${name}. Envoyez SHOW pour voir vos décisions.`,
    voteNeedsDecision:
      "Envoyez VOTE et le nom d'une décision, par exemple VOTE columbus.",
  },
  pt: {
    browseHint: (slug) =>
      `Envie PROPOSALS${slug ? ` ${slug}` : ''} para ver a cédula.`,
    welcome: (name) => `Bem-vindo a ${name}.`,
    welcomeSteps:
      'Dois passos rápidos para se inscrever: seu endereço e uma breve declaração. Não é preciso documento.',
    welcomeAsk: 'Qual é o seu endereço?',
    thatIs: (term) => `Fica em ${term}.`,
    addressFound: 'Endereço encontrado.',
    agreePrompt: (name) => `Responda AGREE para se inscrever em ${name}:`,
    addressNotFound:
      'Não encontramos esse endereço. Envie-o novamente com rua, cidade e código postal.',
    addressLookupFailed:
      'A busca de endereços não está funcionando agora. Envie seu endereço novamente em alguns minutos.',
    addressOutside: (name) =>
      `Esse endereço fica fora dos distritos de ${name}, então você não pode se inscrever. Envie SHOW para ver suas outras decisões.`,
    enrolledBudget: (budget, scope) =>
      `Você está inscrito. Você tem ${budget} para propostas de ${scope}.`,
    enrolledPlain: (name) => `Você está inscrito para votar em ${name}.`,
    nothingToAffirm:
      'Não há nada para confirmar. Envie VOTE e o nome de uma decisão para se inscrever.',
    noEnrolmentNeeded: (name, hint) =>
      `Não é preciso se inscrever em ${name}. A votação está aberta. ${hint}`,
    votingClosed: (name) =>
      `A votação não está aberta para ${name}. Envie SHOW para ver suas decisões.`,
    voteNeedsDecision:
      'Envie VOTE e o nome de uma decisão, por exemplo VOTE columbus.',
  },
  ar: {
    browseHint: (slug) =>
      `أرسل PROPOSALS${slug ? ` ${slug}` : ''} لتصفح ورقة الاقتراع.`,
    welcome: (name) => `مرحبًا بك في ${name}.`,
    welcomeSteps:
      'خطوتان سريعتان للتسجيل: عنوانك، ثم إقرار قصير. لا حاجة إلى هوية.',
    welcomeAsk: 'ما هو عنوانك؟',
    thatIs: (term) => `هذا العنوان في ${term}.`,
    addressFound: 'تم العثور على العنوان.',
    agreePrompt: (name) => `أرسل AGREE للتسجيل في ${name}:`,
    addressNotFound:
      'لم نعثر على هذا العنوان. أرسله مرة أخرى مع الشارع والمدينة والرمز البريدي.',
    addressLookupFailed:
      'البحث عن العناوين لا يعمل الآن. أرسل عنوانك مرة أخرى بعد بضع دقائق.',
    addressOutside: (name) =>
      `هذا العنوان خارج مناطق ${name}، لذلك لا يمكنك التسجيل فيه. أرسل SHOW لرؤية قراراتك الأخرى.`,
    enrolledBudget: (budget, scope) =>
      `تم تسجيلك. لديك ${budget} لمقترحات ${scope}.`,
    enrolledPlain: (name) => `تم تسجيلك للتصويت في ${name}.`,
    nothingToAffirm: 'لا يوجد ما تؤكده. أرسل VOTE واسم القرار للتسجيل.',
    noEnrolmentNeeded: (name, hint) =>
      `لا حاجة إلى التسجيل في ${name}. التصويت مفتوح. ${hint}`,
    votingClosed: (name) =>
      `التصويت غير مفتوح في ${name}. أرسل SHOW لرؤية قراراتك.`,
    voteNeedsDecision: 'أرسل VOTE واسم القرار، مثلًا VOTE columbus.',
  },
  bn: {
    browseHint: (slug) => `ব্যালট দেখতে PROPOSALS${slug ? ` ${slug}` : ''} পাঠান।`,
    welcome: (name) => `${name}-এ স্বাগতম।`,
    welcomeSteps:
      'নিবন্ধনের দুটি সহজ ধাপ: আপনার ঠিকানা, তারপর একটি ছোট ঘোষণা। কোনো পরিচয়পত্র লাগবে না।',
    welcomeAsk: 'আপনার ঠিকানা কী?',
    thatIs: (term) => `এটি ${term}-এর মধ্যে।`,
    addressFound: 'ঠিকানা পাওয়া গেছে।',
    agreePrompt: (name) => `${name}-এ নিবন্ধন করতে AGREE লিখে উত্তর দিন:`,
    addressNotFound: 'ঠিকানাটি পাওয়া যায়নি। রাস্তা, শহর ও জিপ কোডসহ আবার পাঠান।',
    addressLookupFailed:
      'ঠিকানা খোঁজার ব্যবস্থা এখন কাজ করছে না। কয়েক মিনিট পরে আপনার ঠিকানা আবার পাঠান।',
    addressOutside: (name) =>
      `এই ঠিকানাটি ${name}-এর এলাকার বাইরে, তাই আপনি এতে নিবন্ধন করতে পারবেন না। আপনার অন্য সিদ্ধান্তগুলো দেখতে SHOW পাঠান।`,
    enrolledBudget: (budget, scope) =>
      `আপনার নিবন্ধন হয়েছে। ${scope}-এর প্রস্তাবগুলোর জন্য আপনার কাছে ${budget} আছে।`,
    enrolledPlain: (name) => `${name}-এ ভোট দেওয়ার জন্য আপনার নিবন্ধন হয়েছে।`,
    nothingToAffirm:
      'নিশ্চিত করার মতো কিছু নেই। নিবন্ধন করতে VOTE এবং একটি সিদ্ধান্তের নাম পাঠান।',
    noEnrolmentNeeded: (name, hint) =>
      `${name}-এর জন্য নিবন্ধনের প্রয়োজন নেই। ভোট চলছে। ${hint}`,
    votingClosed: (name) =>
      `${name}-এর ভোট এখন খোলা নেই। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান।`,
    voteNeedsDecision: 'VOTE এবং একটি সিদ্ধান্তের নাম পাঠান, যেমন VOTE columbus।',
  },
  so: {
    browseHint: (slug) =>
      `U dir PROPOSALS${slug ? ` ${slug}` : ''} si aad u eegto warqadda codbixinta.`,
    welcome: (name) => `Ku soo dhawoow ${name}.`,
    welcomeSteps:
      'Laba tallaabo oo degdeg ah si aad isu diiwaan geliso: cinwaankaaga, kadib caddayn gaaban. Aqoonsi looma baahna.',
    welcomeAsk: 'Waa maxay cinwaankaagu?',
    thatIs: (term) => `Taasi waa ${term}.`,
    addressFound: 'Cinwaanka waa la helay.',
    agreePrompt: (name) =>
      `Ku jawaab AGREE si aad isugu diiwaan geliso ${name}:`,
    addressNotFound:
      'Cinwaankaas lama helin. Mar kale soo dir adigoo ku daraya waddada, magaalada iyo koodhka boostada.',
    addressLookupFailed:
      'Raadinta cinwaanka hadda ma shaqaynayso. Cinwaankaaga mar kale soo dir dhowr daqiiqo kadib.',
    addressOutside: (name) =>
      `Cinwaankaasi wuxuu ka baxsan yahay degmooyinka ${name}, markaa iskama diiwaan gelin kartid. U dir SHOW si aad u aragto go'aannadaada kale.`,
    enrolledBudget: (budget, scope) =>
      `Waad is diiwaan gelisay. Waxaad haysataa ${budget} oo loogu talagalay soo jeedimaha ${scope}.`,
    enrolledPlain: (name) =>
      `Waxaad isu diiwaan gelisay inaad ka codeyso ${name}.`,
    nothingToAffirm:
      "Ma jiro wax la xaqiijiyo. U dir VOTE iyo magaca go'aan si aad isu diiwaan geliso.",
    noEnrolmentNeeded: (name, hint) =>
      `Diiwaangelin looma baahna ${name}. Codbixintu way furan tahay. ${hint}`,
    votingClosed: (name) =>
      `Codbixintu uma furna ${name}. U dir SHOW si aad u aragto go'aannadaada.`,
    voteNeedsDecision: "U dir VOTE iyo magaca go'aan, tusaale VOTE columbus.",
  },
  hu: {
    browseHint: (slug) =>
      `A szavazólap böngészéséhez küldje: PROPOSALS${slug ? ` ${slug}` : ''}.`,
    welcome: (name) => `Üdvözöljük: ${name}.`,
    welcomeSteps:
      'Két gyors lépés a regisztrációhoz: a lakcíme, majd egy rövid nyilatkozat. Igazolvány nem szükséges.',
    welcomeAsk: 'Mi a lakcíme?',
    thatIs: (term) => `Körzet: ${term}.`,
    addressFound: 'Cím megtalálva.',
    agreePrompt: (name) =>
      `Regisztráció: ${name}. Megerősítéshez válaszoljon AGREE szóval:`,
    addressNotFound:
      'A cím nem található. Küldje el újra az utcával, várossal és irányítószámmal.',
    addressLookupFailed:
      'A címkeresés most nem működik. Küldje el újra a címét néhány perc múlva.',
    addressOutside: (name) =>
      `Ez a cím kívül esik a döntés körzetein (${name}), ezért nem regisztrálhat. A többi döntéséhez küldje a SHOW szót.`,
    enrolledBudget: (budget, scope) =>
      `Regisztrált. Keret: ${budget} (${scope} javaslatai).`,
    enrolledPlain: (name) => `Regisztrált a szavazásra: ${name}.`,
    nothingToAffirm:
      'Nincs mit megerősíteni. A regisztrációhoz küldje a VOTE szót és egy döntés nevét.',
    noEnrolmentNeeded: (name, hint) =>
      `Ehhez nem kell regisztrálni: ${name}. A szavazás nyitva. ${hint}`,
    votingClosed: (name) =>
      `A szavazás nincs nyitva: ${name}. A döntései megtekintéséhez küldje a SHOW szót.`,
    voteNeedsDecision:
      'Küldje a VOTE szót és egy döntés nevét, például VOTE columbus.',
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
