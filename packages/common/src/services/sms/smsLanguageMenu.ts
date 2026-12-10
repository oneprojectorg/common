import type { SupportedLocale } from '../translation/locales';
import { type SmsCopyLocale, toSmsCopyLocale } from './smsCopyLocale';

interface SmsLanguageOption {
  digit: number;
  locale: SupportedLocale;
  name: string;
}

export const SMS_LANGUAGE_MENU: ReadonlyArray<SmsLanguageOption> = [
  { digit: 1, locale: 'en', name: 'English' },
  { digit: 2, locale: 'es', name: 'Español' },
  { digit: 3, locale: 'ar', name: 'العربية' },
  { digit: 4, locale: 'fr', name: 'Français' },
  { digit: 5, locale: 'pt', name: 'Português' },
  { digit: 6, locale: 'bn', name: 'বাংলা' },
  { digit: 7, locale: 'so', name: 'Soomaali' },
  { digit: 8, locale: 'hu', name: 'Magyar' },
];

const formatOption = (option: SmsLanguageOption): string =>
  `${option.digit} ${option.name}`;

const MENU_HEADER: Record<SmsCopyLocale, string> = {
  en: 'Choose your language. Reply with a number:',
  es: 'Elige tu idioma. Responde con un numero:',
  fr: 'Choisissez votre langue. Répondez avec un numéro :',
  pt: 'Escolha seu idioma. Responda com um número:',
  ar: 'اختر لغتك. أرسل رقمًا:',
  bn: 'আপনার ভাষা বেছে নিন। একটি নম্বর দিয়ে উত্তর দিন:',
  so: 'Dooro luqaddaada. Ku jawaab lambar:',
  hu: 'Válasszon nyelvet. Válaszoljon egy számmal:',
};

export const formatSmsLanguageMenu = (locale: SupportedLocale): string =>
  [
    MENU_HEADER[toSmsCopyLocale(locale)],
    ...SMS_LANGUAGE_MENU.map(formatOption),
  ].join('\n');

const CONFIRMATIONS: Record<SupportedLocale, string> = {
  en: 'Language set: English',
  es: 'Idioma configurado: Español',
  ar: 'تم تعيين اللغة: العربية',
  fr: 'Langue choisie : Français',
  pt: 'Idioma definido: Português',
  bn: 'ভাষা নির্বাচিত: বাংলা',
  so: 'Luqadda la dejiyay: Soomaali',
  hu: 'Beállított nyelv: Magyar',
};

export const formatSmsLanguageConfirmation = (
  locale: SupportedLocale,
): string => CONFIRMATIONS[locale];
