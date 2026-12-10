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
  fr: {
    showHintOnLine: "Envoyez SHOW pour voir l'état de cette décision.",
    showHintOffLine: 'Envoyez SHOW pour voir vos autres décisions.',
    submitted:
      "Félicitations, votre bulletin est enregistré ! Un bulletin par personne, et votre vote n'est jamais public.",
    alreadySubmitted:
      'Votre bulletin est déjà enregistré. Un bulletin par personne.',
    emptySubmit: (slug) =>
      `Votre bulletin est vide. Envoyez PROPOSALS${slug ? ` ${slug}` : ''} pour parcourir, puis un numéro pour choisir.`,
    outsideScope:
      'Un choix est hors de votre district. Envoyez LIST, puis REMOVE avec son numéro.',
    ballotEmpty:
      'Votre bulletin est vide. Envoyez un numéro de votre guide, ou PROPOSALS pour parcourir.',
    needsDecision:
      "Envoyez d'abord PROPOSALS et le nom d'une décision, puis choisissez par numéro.",
    removeUsage: 'Envoyez REMOVE et un numéro, par exemple REMOVE 214.',
    moveUsage:
      'Envoyez MOVE, un numéro et une position, par exemple MOVE 214 1.',
    firstPickFooter:
      'Pour ajouter un autre choix, envoyez son numéro. Envoyez PROPOSALS pour parcourir, LIST pour voir votre bulletin, ou DONE pour le vérifier.',
    laterPickFooter:
      'Envoyez un autre numéro, PROPOSALS pour parcourir, ou DONE pour vérifier.',
    rankingNote:
      'Votre ordre est votre classement : si un choix ne peut pas être financé, votre soutien passe à votre choix suivant.',
    submitPrompt: 'Répondez SUBMIT pour envoyer votre bulletin.',
    listFooter: 'Envoyez DONE pour vérifier, ou un numéro pour ajouter.',
    pick: (position, title) => `Choix ${position} : ${title}`,
    left: (remaining) => `Il vous reste ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `${title} coûte ${cost}. Il vous reste ${remaining}.`,
    overBudgetHint:
      'Répondez REMOVE et un numéro pour faire de la place, ou choisissez un projet moins cher.',
    duplicate: (title, position) =>
      `${title} est déjà le choix ${position}. Envoyez LIST pour voir votre bulletin.`,
    ballotHeading: (scope) => `Votre bulletin pour ${scope} :`,
    totals: (allocated, unspent) =>
      `${allocated} attribués, ${unspent} non dépensés.`,
    removed: (title) => `${title} retiré.`,
    removedLeft: (title, remaining) =>
      `${title} retiré. Il vous reste ${remaining}.`,
    removedHint: 'Envoyez un numéro pour ajouter, ou DONE pour vérifier.',
    moved: (title, position) =>
      `${title} est maintenant le choix ${position}. Envoyez LIST pour voir le nouvel ordre.`,
    notOnYourBallot: (code) =>
      `Aucun choix numéro ${code} sur votre bulletin. Envoyez LIST pour voir vos choix.`,
    refused: (reason) =>
      `Votre bulletin n'a pas été envoyé : ${reason}\nEnvoyez DONE pour vérifier votre bulletin.`,
    limitReached: (title, limit) =>
      `${title} n'a pas été ajouté : votre bulletin contient déjà le nombre maximal de choix (${limit}). Retirez-en un avec REMOVE pour en ajouter un autre.`,
  },
  pt: {
    showHintOnLine: 'Envie SHOW para ver o status desta decisão.',
    showHintOffLine: 'Envie SHOW para ver suas outras decisões.',
    submitted:
      'Parabéns, sua cédula foi registrada! Uma cédula por pessoa, e seu voto nunca é público.',
    alreadySubmitted: 'Sua cédula já foi registrada. Uma cédula por pessoa.',
    emptySubmit: (slug) =>
      `Sua cédula está vazia. Envie PROPOSALS${slug ? ` ${slug}` : ''} para ver as propostas, depois um número para escolher.`,
    outsideScope:
      'Uma escolha está fora do seu distrito. Envie LIST, depois REMOVE com o número dela.',
    ballotEmpty:
      'Sua cédula está vazia. Envie um número do seu guia, ou PROPOSALS para ver as propostas.',
    needsDecision:
      'Envie PROPOSALS e o nome de uma decisão primeiro, depois escolha pelo número.',
    removeUsage: 'Envie REMOVE e um número, por exemplo REMOVE 214.',
    moveUsage: 'Envie MOVE, um número e uma posição, por exemplo MOVE 214 1.',
    firstPickFooter:
      'Para adicionar outra escolha, envie o número dela. Envie PROPOSALS para ver as propostas, LIST para ver sua cédula, ou DONE para revisar.',
    laterPickFooter:
      'Envie outro número, PROPOSALS para ver as propostas, ou DONE para revisar.',
    rankingNote:
      'Sua ordem é sua classificação: se uma escolha não puder ser financiada, seu apoio passa para a próxima escolha.',
    submitPrompt: 'Responda SUBMIT para enviar sua cédula.',
    listFooter: 'Envie DONE para revisar, ou um número para adicionar.',
    pick: (position, title) => `Escolha ${position}: ${title}`,
    left: (remaining) => `Restam ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `${title} custa ${cost}. Restam ${remaining}.`,
    overBudgetHint:
      'Responda REMOVE e um número para liberar espaço, ou escolha um projeto menor.',
    duplicate: (title, position) =>
      `${title} já é a escolha ${position}. Envie LIST para ver sua cédula.`,
    ballotHeading: (scope) => `Sua cédula de ${scope}:`,
    totals: (allocated, unspent) =>
      `${allocated} alocados, ${unspent} não gastos.`,
    removed: (title) => `${title} removida.`,
    removedLeft: (title, remaining) =>
      `${title} removida. Restam ${remaining}.`,
    removedHint: 'Envie um número para adicionar, ou DONE para revisar.',
    moved: (title, position) =>
      `${title} agora é a escolha ${position}. Envie LIST para ver a nova ordem.`,
    notOnYourBallot: (code) =>
      `Nenhuma escolha com o número ${code} está na sua cédula. Envie LIST para ver suas escolhas.`,
    refused: (reason) =>
      `Sua cédula não foi enviada: ${reason}\nEnvie DONE para revisar sua cédula.`,
    limitReached: (title, limit) =>
      `${title} não foi adicionada: sua cédula já tem o máximo de escolhas (${limit}). Use REMOVE para retirar uma e adicionar outra.`,
  },
  ar: {
    showHintOnLine: 'أرسل SHOW لرؤية حالة هذا القرار.',
    showHintOffLine: 'أرسل SHOW لرؤية قراراتك الأخرى.',
    submitted:
      'تهانينا، تم تسجيل ورقة اقتراعك! ورقة اقتراع واحدة لكل شخص، وصوتك لا يُعلن أبدًا.',
    alreadySubmitted:
      'تم تسجيل ورقة اقتراعك بالفعل. ورقة اقتراع واحدة لكل شخص.',
    emptySubmit: (slug) =>
      `ورقة اقتراعك فارغة. أرسل PROPOSALS${slug ? ` ${slug}` : ''} للتصفح، ثم رقمًا للاختيار.`,
    outsideScope: 'أحد اختياراتك خارج منطقتك. أرسل LIST، ثم REMOVE مع رقمه.',
    ballotEmpty: 'ورقة اقتراعك فارغة. أرسل رقمًا من دليلك، أو PROPOSALS للتصفح.',
    needsDecision: 'أرسل PROPOSALS واسم القرار أولًا، ثم اختر بالرقم.',
    removeUsage: 'أرسل REMOVE ورقمًا، مثلًا REMOVE 214.',
    moveUsage: 'أرسل MOVE ورقمًا وترتيبًا، مثلًا MOVE 214 1.',
    firstPickFooter:
      'لإضافة اختيار آخر، أرسل رقمه. أرسل PROPOSALS للتصفح، أو LIST لرؤية ورقة اقتراعك، أو DONE للمراجعة.',
    laterPickFooter: 'أرسل رقمًا آخر، أو PROPOSALS للتصفح، أو DONE للمراجعة.',
    rankingNote:
      'ترتيبك هو تصنيفك: إذا تعذر تمويل أحد اختياراتك، ينتقل دعمك إلى اختيارك التالي.',
    submitPrompt: 'أرسل SUBMIT لإرسال ورقة اقتراعك.',
    listFooter: 'أرسل DONE للمراجعة، أو رقمًا للإضافة.',
    pick: (position, title) => `الاختيار ${position}: ${title}`,
    left: (remaining) => `المتبقي لديك: ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `تكلفة ${title} هي ${cost}. المتبقي لديك: ${remaining}.`,
    overBudgetHint: 'أرسل REMOVE ورقمًا لإفساح المجال، أو اختر مشروعًا أصغر.',
    duplicate: (title, position) =>
      `${title} هو بالفعل الاختيار ${position}. أرسل LIST لرؤية ورقة اقتراعك.`,
    ballotHeading: (scope) => `ورقة اقتراعك في ${scope}:`,
    totals: (allocated, unspent) =>
      `المخصص: ${allocated}، غير المنفق: ${unspent}.`,
    removed: (title) => `تم حذف ${title}.`,
    removedLeft: (title, remaining) =>
      `تم حذف ${title}. المتبقي لديك: ${remaining}.`,
    removedHint: 'أرسل رقمًا للإضافة، أو DONE للمراجعة.',
    moved: (title, position) =>
      `${title} الآن هو الاختيار ${position}. أرسل LIST لرؤية الترتيب الجديد.`,
    notOnYourBallot: (code) =>
      `لا يوجد اختيار برقم ${code} في ورقة اقتراعك. أرسل LIST لرؤية اختياراتك.`,
    refused: (reason) =>
      `لم يتم إرسال ورقة اقتراعك: ${reason}\nأرسل DONE لمراجعة ورقة اقتراعك.`,
    limitReached: (title, limit) =>
      `لم تتم إضافة ${title}: ورقة اقتراعك تحتوي بالفعل على الحد الأقصى من الاختيارات (${limit}). أرسل REMOVE لحذف اختيار وإضافة آخر.`,
  },
  bn: {
    showHintOnLine: 'এই সিদ্ধান্তের অবস্থা দেখতে SHOW পাঠান।',
    showHintOffLine: 'আপনার অন্য সিদ্ধান্তগুলো দেখতে SHOW পাঠান।',
    submitted:
      'অভিনন্দন, আপনার ব্যালট জমা হয়েছে! প্রতি জনে একটি ব্যালট, এবং আপনার ভোট কখনো প্রকাশ করা হয় না।',
    alreadySubmitted: 'আপনার ব্যালট আগেই জমা হয়েছে। প্রতি জনে একটি ব্যালট।',
    emptySubmit: (slug) =>
      `আপনার ব্যালট খালি। দেখতে PROPOSALS${slug ? ` ${slug}` : ''} পাঠান, তারপর বাছাই করতে একটি নম্বর পাঠান।`,
    outsideScope:
      'একটি বাছাই আপনার এলাকার বাইরে। LIST পাঠান, তারপর তার নম্বরসহ REMOVE পাঠান।',
    ballotEmpty:
      'আপনার ব্যালট খালি। আপনার গাইড থেকে একটি নম্বর পাঠান, অথবা দেখতে PROPOSALS পাঠান।',
    needsDecision:
      'আগে PROPOSALS এবং একটি সিদ্ধান্তের নাম পাঠান, তারপর নম্বর দিয়ে বাছাই করুন।',
    removeUsage: 'REMOVE এবং একটি নম্বর পাঠান, যেমন REMOVE 214।',
    moveUsage: 'MOVE, একটি নম্বর এবং একটি অবস্থান পাঠান, যেমন MOVE 214 1।',
    firstPickFooter:
      'আরেকটি বাছাই যোগ করতে তার নম্বর পাঠান। দেখতে PROPOSALS, ব্যালট দেখতে LIST, অথবা পর্যালোচনা করতে DONE পাঠান।',
    laterPickFooter: 'আরেকটি নম্বর, দেখতে PROPOSALS, অথবা পর্যালোচনা করতে DONE পাঠান।',
    rankingNote:
      'আপনার ক্রমই আপনার পছন্দের তালিকা: কোনো বাছাইয়ে অর্থায়ন না হলে আপনার সমর্থন পরের পছন্দে যাবে।',
    submitPrompt: 'ব্যালট জমা দিতে SUBMIT লিখে উত্তর দিন।',
    listFooter: 'পর্যালোচনা করতে DONE, অথবা যোগ করতে একটি নম্বর পাঠান।',
    pick: (position, title) => `বাছাই ${position}: ${title}`,
    left: (remaining) => `বাকি আছে ${remaining}।`,
    overBudget: (title, cost, remaining) =>
      `${title}-এর খরচ ${cost}। আপনার বাকি আছে ${remaining}।`,
    overBudgetHint:
      'জায়গা করতে REMOVE এবং একটি নম্বর পাঠান, অথবা একটি ছোট প্রকল্প বাছাই করুন।',
    duplicate: (title, position) =>
      `${title} আগেই বাছাই ${position}। ব্যালট দেখতে LIST পাঠান।`,
    ballotHeading: (scope) => `${scope}-এর জন্য আপনার ব্যালট:`,
    totals: (allocated, unspent) => `বরাদ্দ ${allocated}, অব্যবহৃত ${unspent}।`,
    removed: (title) => `${title} সরানো হয়েছে।`,
    removedLeft: (title, remaining) =>
      `${title} সরানো হয়েছে। বাকি আছে ${remaining}।`,
    removedHint: 'যোগ করতে একটি নম্বর, অথবা পর্যালোচনা করতে DONE পাঠান।',
    moved: (title, position) =>
      `${title} এখন বাছাই ${position}। নতুন ক্রম দেখতে LIST পাঠান।`,
    notOnYourBallot: (code) =>
      `${code} নম্বরের কোনো বাছাই আপনার ব্যালটে নেই। আপনার বাছাই দেখতে LIST পাঠান।`,
    refused: (reason) =>
      `আপনার ব্যালট জমা হয়নি: ${reason}\nব্যালট পর্যালোচনা করতে DONE পাঠান।`,
    limitReached: (title, limit) =>
      `${title} যোগ করা হয়নি: আপনার ব্যালটে সর্বোচ্চ সংখ্যক বাছাই (${limit}) আছে। আরেকটি যোগ করতে REMOVE দিয়ে একটি সরান।`,
  },
  so: {
    showHintOnLine: "U dir SHOW si aad u aragto xaaladda go'aankan.",
    showHintOffLine: "U dir SHOW si aad u aragto go'aannadaada kale.",
    submitted:
      'Hambalyo, warqaddaada codbixinta waa la diiwaan geliyay! Hal warqad qofkiiba, codkaagana weligii lama shaaciyo.',
    alreadySubmitted:
      'Warqaddaada codbixinta horay ayaa loo diiwaan geliyay. Hal warqad qofkiiba.',
    emptySubmit: (slug) =>
      `Warqaddaadu waa madhan tahay. U dir PROPOSALS${slug ? ` ${slug}` : ''} si aad u eegto, kadibna lambar si aad u doorato.`,
    outsideScope:
      'Doorasho ayaa ka baxsan degmadaada. U dir LIST, kadibna REMOVE iyo lambarkeeda.',
    ballotEmpty:
      'Warqaddaadu waa madhan tahay. U dir lambar ka mid ah hagahaaga, ama PROPOSALS si aad u eegto.',
    needsDecision:
      "Marka hore u dir PROPOSALS iyo magaca go'aan, kadib lambar ku dooro.",
    removeUsage: 'U dir REMOVE iyo lambar, tusaale REMOVE 214.',
    moveUsage: 'U dir MOVE, lambar iyo kaalin, tusaale MOVE 214 1.',
    firstPickFooter:
      'Si aad doorasho kale ugu darto, u dir lambarkeeda. U dir PROPOSALS si aad u eegto, LIST si aad u aragto warqaddaada, ama DONE si aad dib ugu eegto.',
    laterPickFooter:
      'U dir lambar kale, PROPOSALS si aad u eegto, ama DONE si aad dib ugu eegto.',
    rankingNote:
      'Kala horreyntaadu waa darajadaada: haddii doorasho aan la maalgelin karin, taageeradaadu waxay u gudbaysaa doorashadaada xigta.',
    submitPrompt: 'Ku jawaab SUBMIT si aad u dirto warqaddaada codbixinta.',
    listFooter: 'U dir DONE si aad dib ugu eegto, ama lambar si aad ugu darto.',
    pick: (position, title) => `Doorasho ${position}: ${title}`,
    left: (remaining) => `Waxaa kuu harsan ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `${title} wuxuu ku kacayaa ${cost}. Waxaa kuu harsan ${remaining}.`,
    overBudgetHint:
      'Ku jawaab REMOVE iyo lambar si aad meel u banneyso, ama dooro mashruuc ka yar.',
    duplicate: (title, position) =>
      `${title} horay ayuu u ahaa doorasho ${position}. U dir LIST si aad u aragto warqaddaada.`,
    ballotHeading: (scope) => `Warqaddaada codbixinta ee ${scope}:`,
    totals: (allocated, unspent) =>
      `${allocated} la qoondeeyay, ${unspent} aan la isticmaalin.`,
    removed: (title) => `${title} waa laga saaray.`,
    removedLeft: (title, remaining) =>
      `${title} waa laga saaray. Waxaa kuu harsan ${remaining}.`,
    removedHint:
      'U dir lambar si aad ugu darto, ama DONE si aad dib ugu eegto.',
    moved: (title, position) =>
      `${title} hadda waa doorasho ${position}. U dir LIST si aad u aragto kala horreynta cusub.`,
    notOnYourBallot: (code) =>
      `Ma jirto doorasho lambarkeedu yahay ${code} oo ku jirta warqaddaada. U dir LIST si aad u aragto doorashooyinkaaga.`,
    refused: (reason) =>
      `Warqaddaada codbixinta lama dirin: ${reason}\nU dir DONE si aad dib ugu eegto warqaddaada.`,
    limitReached: (title, limit) =>
      `${title} lama darin: warqaddaadu waxay horay u haysaa inta ugu badan ee doorashooyinka (${limit}). Mid ka saar adigoo isticmaalaya REMOVE si aad mid kale ugu darto.`,
  },
  hu: {
    showHintOnLine: 'A döntés állapotához küldje a SHOW szót.',
    showHintOffLine: 'A többi döntése megtekintéséhez küldje a SHOW szót.',
    submitted:
      'Gratulálunk, a szavazólapját rögzítettük! Személyenként egy szavazólap, és a szavazata soha nem nyilvános.',
    alreadySubmitted:
      'A szavazólapját már rögzítettük. Személyenként egy szavazólap.',
    emptySubmit: (slug) =>
      `A szavazólapja üres. Böngészéshez küldje: PROPOSALS${slug ? ` ${slug}` : ''}, majd egy számot a választáshoz.`,
    outsideScope:
      'Az egyik választása kívül esik a körzetén. Küldje a LIST szót, majd a REMOVE szót a számával.',
    ballotEmpty:
      'A szavazólapja üres. Küldjön egy számot az útmutatójából, vagy a PROPOSALS szót a böngészéshez.',
    needsDecision:
      'Először küldje a PROPOSALS szót és egy döntés nevét, majd válasszon szám szerint.',
    removeUsage: 'Küldje a REMOVE szót és egy számot, például REMOVE 214.',
    moveUsage:
      'Küldje a MOVE szót, egy számot és egy helyet, például MOVE 214 1.',
    firstPickFooter:
      'Újabb választáshoz küldje el a számát. Böngészés: PROPOSALS, szavazólap: LIST, áttekintés: DONE.',
    laterPickFooter:
      'Küldjön egy újabb számot, vagy: PROPOSALS a böngészéshez, DONE az áttekintéshez.',
    rankingNote:
      'A sorrend az Ön rangsora: ha egy választása nem finanszírozható, a támogatása a következő választására száll át.',
    submitPrompt: 'A szavazólap leadásához válaszoljon SUBMIT szóval.',
    listFooter: 'Áttekintés: DONE. Hozzáadás: küldjön egy számot.',
    pick: (position, title) => `${position}. választás: ${title}`,
    left: (remaining) => `Maradt: ${remaining}.`,
    overBudget: (title, cost, remaining) =>
      `${title} ára ${cost}. Maradt: ${remaining}.`,
    overBudgetHint:
      'Helyet a REMOVE szóval és egy számmal szabadíthat fel, vagy válasszon kisebb projektet.',
    duplicate: (title, position) =>
      `${title} már szerepel, ${position}. helyen. A szavazólaphoz küldje a LIST szót.`,
    ballotHeading: (scope) => `Az Ön szavazólapja (${scope}):`,
    totals: (allocated, unspent) =>
      `Elosztva: ${allocated}, fel nem használt: ${unspent}.`,
    removed: (title) => `Törölve: ${title}.`,
    removedLeft: (title, remaining) =>
      `Törölve: ${title}. Maradt: ${remaining}.`,
    removedHint: 'Hozzáadáshoz küldjön egy számot, áttekintéshez a DONE szót.',
    moved: (title, position) =>
      `${title} új helye: ${position}. Az új sorrendhez küldje a LIST szót.`,
    notOnYourBallot: (code) =>
      `Nincs ${code} számú választás a szavazólapján. A választásaihoz küldje a LIST szót.`,
    refused: (reason) =>
      `A szavazólapját nem adtuk le: ${reason}\nA szavazólap áttekintéséhez küldje a DONE szót.`,
    limitReached: (title, limit) =>
      `${title} nem került fel: a szavazólapján már a megengedett legtöbb választás szerepel (${limit}). Újabbhoz előbb töröljön egyet a REMOVE szóval.`,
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
