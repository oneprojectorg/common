import type { SupportedLocale } from '../translation/locales';
import { toSmsCopyLocale } from './smsCopyLocale';

const ACK = {
  en: 'Just a moment...',
  es: 'Un momento...',
} as const;

export const smsCommandAckMessage = (
  locale: SupportedLocale | undefined,
): string => ACK[toSmsCopyLocale(locale)];
