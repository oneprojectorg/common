import type { SupportedLocale } from '../translation/locales';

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

export const formatSmsLanguageMenu = (): string =>
  [
    'Choose your language. Reply with a number:',
    ...SMS_LANGUAGE_MENU.map(formatOption),
  ].join('\n');

// The welcome is already in English, so it offers only the other languages.
export const formatSmsWelcomeLanguageLine = (): string => {
  const others = SMS_LANGUAGE_MENU.filter((option) => option.locale !== 'en')
    .map(formatOption)
    .join(', ');
  return `Other languages, reply with the number: ${others}`;
};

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
