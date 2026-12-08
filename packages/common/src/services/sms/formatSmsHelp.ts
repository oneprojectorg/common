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
};

export const formatSmsCommandList = (locale: SupportedLocale): string =>
  COMMAND_LIST[toSmsCopyLocale(locale)].join('\n');
