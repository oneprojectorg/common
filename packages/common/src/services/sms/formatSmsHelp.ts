import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';

const HELP: Record<SmsCopyLocale, { onLine: string; offLine: string }> = {
  en: {
    onLine:
      "Sorry, we didn't understand that. Text PROPOSALS to browse the ballot, LIST to see your picks, or INFO-HELP for every command.\nReply STOP to unsubscribe.",
    offLine:
      "Sorry, we didn't understand that. Text SHOW to see your decisions, or SHOW and a decision name, for example SHOW columbus.\nReply STOP to unsubscribe.",
  },
  es: {
    onLine:
      'No entendimos tu mensaje. Envia PROPOSALS para ver la boleta, LIST para ver tus selecciones, o INFO-HELP para todos los comandos.\nResponde STOP para darte de baja.',
    offLine:
      'No entendimos tu mensaje. Envia SHOW para ver tus decisiones, o SHOW y el nombre de una decision, por ejemplo SHOW columbus.\nResponde STOP para darte de baja.',
  },
  fr: {
    onLine:
      "Désolé, nous n'avons pas compris. Envoyez PROPOSALS pour parcourir le bulletin, LIST pour voir vos choix, ou INFO-HELP pour toutes les commandes.\nRépondez STOP pour vous désabonner.",
    offLine:
      "Désolé, nous n'avons pas compris. Envoyez SHOW pour voir vos décisions, ou SHOW et le nom d'une décision, par exemple SHOW columbus.\nRépondez STOP pour vous désabonner.",
  },
  pt: {
    onLine:
      'Desculpe, não entendemos. Envie PROPOSALS para ver a cédula, LIST para ver suas escolhas, ou INFO-HELP para todos os comandos.\nResponda STOP para cancelar a inscrição.',
    offLine:
      'Desculpe, não entendemos. Envie SHOW para ver suas decisões, ou SHOW e o nome de uma decisão, por exemplo SHOW columbus.\nResponda STOP para cancelar a inscrição.',
  },
  ar: {
    onLine:
      'عذرًا، لم نفهم رسالتك. أرسل PROPOSALS لتصفح ورقة الاقتراع، أو LIST لرؤية اختياراتك، أو INFO-HELP لكل الأوامر.\nأرسل STOP لإلغاء الاشتراك.',
    offLine:
      'عذرًا، لم نفهم رسالتك. أرسل SHOW لرؤية قراراتك، أو SHOW واسم القرار، مثلًا SHOW columbus.\nأرسل STOP لإلغاء الاشتراك.',
  },
  bn: {
    onLine:
      'দুঃখিত, আমরা বুঝতে পারিনি। ব্যালট দেখতে PROPOSALS, আপনার বাছাই দেখতে LIST, অথবা সব কমান্ডের জন্য INFO-HELP পাঠান।\nসদস্যতা বাতিল করতে STOP লিখে উত্তর দিন।',
    offLine:
      'দুঃখিত, আমরা বুঝতে পারিনি। আপনার সিদ্ধান্তগুলো দেখতে SHOW পাঠান, অথবা SHOW এবং একটি সিদ্ধান্তের নাম, যেমন SHOW columbus।\nসদস্যতা বাতিল করতে STOP লিখে উত্তর দিন।',
  },
  so: {
    onLine:
      'Waan ka xunnahay, ma aanan fahmin. U dir PROPOSALS si aad u eegto warqadda codbixinta, LIST si aad u aragto doorashooyinkaaga, ama INFO-HELP dhammaan amarrada.\nKu jawaab STOP si aad isaga baxdo.',
    offLine:
      "Waan ka xunnahay, ma aanan fahmin. U dir SHOW si aad u aragto go'aannadaada, ama SHOW iyo magaca go'aan, tusaale SHOW columbus.\nKu jawaab STOP si aad isaga baxdo.",
  },
  hu: {
    onLine:
      'Elnézést, ezt nem értettük. Küldje a PROPOSALS szót a szavazólap böngészéséhez, a LIST szót a választásaihoz, vagy az INFO-HELP szót az összes parancshoz.\nA leiratkozáshoz válaszoljon STOP szóval.',
    offLine:
      'Elnézést, ezt nem értettük. Küldje a SHOW szót a döntései megtekintéséhez, vagy a SHOW szót és egy döntés nevét, például SHOW columbus.\nA leiratkozáshoz válaszoljon STOP szóval.',
  },
};

export const formatSmsHelp = ({
  onLine,
  locale,
}: {
  onLine: boolean;
  locale: SupportedLocale;
}): string => {
  const copy = HELP[toSmsCopyLocale(locale)];
  return onLine ? copy.onLine : copy.offLine;
};

const COMMAND_LIST: Record<SmsCopyLocale, ReadonlyArray<string>> = {
  en: [
    'Commands:',
    'SHOW [name] your decisions, or one of them',
    'VOTE [name] register to vote',
    'AGREE confirm your registration',
    'PROPOSALS [name] browse the ballot',
    'MORE next page',
    'INFO [number] one proposal',
    'LIST your picks',
    'MOVE [number] [position] reorder a pick',
    'REMOVE [number] drop a pick',
    'DONE review your ballot',
    'SUBMIT cast it',
    'LANGUAGE choose your language',
    'INFO-HELP this list',
    'Reply STOP to unsubscribe.',
  ],
  es: [
    'Comandos:',
    'SHOW [nombre] tus decisiones, o una de ellas',
    'VOTE [nombre] registrate para votar',
    'AGREE confirma tu registro',
    'PROPOSALS [nombre] explora la boleta',
    'MORE siguiente pagina',
    'INFO [numero] una propuesta',
    'LIST tus selecciones',
    'MOVE [numero] [posicion] reordena una seleccion',
    'REMOVE [numero] quita una seleccion',
    'DONE revisa tu boleta',
    'SUBMIT emite tu boleta',
    'LANGUAGE elige tu idioma',
    'INFO-HELP esta lista',
    'Responde STOP para darte de baja.',
  ],
  fr: [
    'Commandes :',
    "SHOW [nom] vos décisions, ou l'une d'elles",
    'VOTE [nom] inscrivez-vous pour voter',
    'AGREE confirmez votre inscription',
    'PROPOSALS [nom] parcourez le bulletin',
    'MORE page suivante',
    'INFO [numéro] une proposition',
    'LIST vos choix',
    "MOVE [numéro] [position] changez l'ordre d'un choix",
    'REMOVE [numéro] retirez un choix',
    'DONE vérifiez votre bulletin',
    'SUBMIT envoyez votre bulletin',
    'LANGUAGE choisissez votre langue',
    'INFO-HELP cette liste',
    'Répondez STOP pour vous désabonner.',
  ],
  pt: [
    'Comandos:',
    'SHOW [nome] suas decisões, ou uma delas',
    'VOTE [nome] inscreva-se para votar',
    'AGREE confirme sua inscrição',
    'PROPOSALS [nome] veja a cédula',
    'MORE próxima página',
    'INFO [número] uma proposta',
    'LIST suas escolhas',
    'MOVE [número] [posição] reordene uma escolha',
    'REMOVE [número] retire uma escolha',
    'DONE revise sua cédula',
    'SUBMIT envie sua cédula',
    'LANGUAGE escolha seu idioma',
    'INFO-HELP esta lista',
    'Responda STOP para cancelar a inscrição.',
  ],
  ar: [
    'الأوامر:',
    'SHOW [الاسم] قراراتك، أو أحدها',
    'VOTE [الاسم] سجّل للتصويت',
    'AGREE أكّد تسجيلك',
    'PROPOSALS [الاسم] تصفح ورقة الاقتراع',
    'MORE الصفحة التالية',
    'INFO [الرقم] مقترح واحد',
    'LIST اختياراتك',
    'MOVE [الرقم] [الترتيب] غيّر ترتيب اختيار',
    'REMOVE [الرقم] احذف اختيارًا',
    'DONE راجع ورقة اقتراعك',
    'SUBMIT أرسل ورقة اقتراعك',
    'LANGUAGE اختر لغتك',
    'INFO-HELP هذه القائمة',
    'أرسل STOP لإلغاء الاشتراك.',
  ],
  bn: [
    'কমান্ডসমূহ:',
    'SHOW [নাম] আপনার সিদ্ধান্তগুলো, অথবা একটি',
    'VOTE [নাম] ভোট দিতে নিবন্ধন করুন',
    'AGREE আপনার নিবন্ধন নিশ্চিত করুন',
    'PROPOSALS [নাম] ব্যালট দেখুন',
    'MORE পরের পাতা',
    'INFO [নম্বর] একটি প্রস্তাব',
    'LIST আপনার বাছাই',
    'MOVE [নম্বর] [অবস্থান] বাছাইয়ের ক্রম বদলান',
    'REMOVE [নম্বর] একটি বাছাই সরান',
    'DONE আপনার ব্যালট পর্যালোচনা করুন',
    'SUBMIT ব্যালট জমা দিন',
    'LANGUAGE আপনার ভাষা বেছে নিন',
    'INFO-HELP এই তালিকা',
    'সদস্যতা বাতিল করতে STOP লিখে উত্তর দিন।',
  ],
  so: [
    'Amarrada:',
    "SHOW [magac] go'aannadaada, ama mid ka mid ah",
    'VOTE [magac] isku diiwaan geli si aad u codeyso',
    'AGREE xaqiiji diiwaangelintaada',
    'PROPOSALS [magac] eeg warqadda codbixinta',
    'MORE bogga xiga',
    'INFO [lambar] hal soo jeedin',
    'LIST doorashooyinkaaga',
    'MOVE [lambar] [kaalin] beddel kala horreynta doorasho',
    'REMOVE [lambar] ka saar doorasho',
    'DONE dib u eeg warqaddaada codbixinta',
    'SUBMIT dir warqaddaada codbixinta',
    'LANGUAGE dooro luqaddaada',
    'INFO-HELP liiskan',
    'Ku jawaab STOP si aad isaga baxdo.',
  ],
  hu: [
    'Parancsok:',
    'SHOW [név] az Ön döntései, vagy egy közülük',
    'VOTE [név] regisztráció a szavazásra',
    'AGREE a regisztráció megerősítése',
    'PROPOSALS [név] a szavazólap böngészése',
    'MORE következő oldal',
    'INFO [szám] egy javaslat',
    'LIST az Ön választásai',
    'MOVE [szám] [hely] egy választás áthelyezése',
    'REMOVE [szám] egy választás törlése',
    'DONE a szavazólap áttekintése',
    'SUBMIT a szavazólap leadása',
    'LANGUAGE nyelv kiválasztása',
    'INFO-HELP ez a lista',
    'A leiratkozáshoz válaszoljon STOP szóval.',
  ],
};

export const formatSmsCommandList = (locale: SupportedLocale): string =>
  COMMAND_LIST[toSmsCopyLocale(locale)].join('\n');
