import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';

const ACK: Record<SmsCopyLocale, string> = {
  en: 'Just a moment...',
  es: 'Un momento...',
  fr: 'Un instant...',
  pt: 'Só um momento...',
  ar: 'لحظة من فضلك...',
  bn: 'একটু অপেক্ষা করুন...',
  so: 'Fadlan sug...',
  hu: 'Egy pillanat...',
};

export const smsCommandAckMessage = (
  locale: SupportedLocale | undefined,
): string => ACK[toSmsCopyLocale(locale)];
