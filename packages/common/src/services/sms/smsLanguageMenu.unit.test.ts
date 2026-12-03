import { describe, expect, it } from 'vitest';

import { SUPPORTED_LOCALES } from '../translation/locales';
import {
  SMS_LANGUAGE_MENU,
  formatSmsLanguageConfirmation,
  formatSmsLanguageMenu,
  formatSmsWelcomeLanguageLine,
} from './smsLanguageMenu';
import { SMS_MAX_BODY_LENGTH, countSmsSegments } from './text';

describe('SMS_LANGUAGE_MENU', () => {
  it('offers every supported locale exactly once', () => {
    const menuLocales = SMS_LANGUAGE_MENU.map((option) => option.locale);
    expect([...menuLocales].sort()).toEqual([...SUPPORTED_LOCALES].sort());
    expect(new Set(menuLocales).size).toBe(menuLocales.length);
  });

  it('numbers the options 1..n with English, Spanish and Arabic first', () => {
    expect(SMS_LANGUAGE_MENU.map((option) => option.digit)).toEqual(
      SMS_LANGUAGE_MENU.map((_, index) => index + 1),
    );
    expect(SMS_LANGUAGE_MENU[0]?.locale).toBe('en');
    expect(SMS_LANGUAGE_MENU[1]?.locale).toBe('es');
    expect(SMS_LANGUAGE_MENU[2]?.locale).toBe('ar');
  });
});

describe('formatSmsLanguageMenu', () => {
  it('lists each digit with the language named in itself and fits one SMS body', () => {
    const menu = formatSmsLanguageMenu();

    for (const option of SMS_LANGUAGE_MENU) {
      expect(menu).toContain(`${option.digit} ${option.name}`);
    }
    expect(menu.length).toBeLessThanOrEqual(SMS_MAX_BODY_LENGTH);
  });

  it('costs at most two billed segments, in the UCS-2 encoding its scripts force', () => {
    expect(countSmsSegments(formatSmsLanguageMenu())).toBeLessThanOrEqual(2);
  });
});

describe('formatSmsWelcomeLanguageLine', () => {
  it('lists every language but English on one line, each with its digit and its own name', () => {
    const line = formatSmsWelcomeLanguageLine();

    expect(line.startsWith('Other languages, reply with the number:')).toBe(
      true,
    );
    expect(line).not.toContain('\n');
    expect(line).not.toContain('English');
    for (const option of SMS_LANGUAGE_MENU.filter(
      (candidate) => candidate.locale !== 'en',
    )) {
      expect(line).toContain(`${option.digit} ${option.name}`);
    }
    expect(line.length).toBeLessThanOrEqual(SMS_MAX_BODY_LENGTH);
  });
});

describe('formatSmsLanguageConfirmation', () => {
  it('confirms in the chosen language and names the language in itself', () => {
    expect(formatSmsLanguageConfirmation('en')).toBe('Language set: English');
    expect(formatSmsLanguageConfirmation('es')).toBe(
      'Idioma configurado: Español',
    );

    for (const option of SMS_LANGUAGE_MENU) {
      expect(formatSmsLanguageConfirmation(option.locale)).toContain(
        option.name,
      );
    }
  });
});
