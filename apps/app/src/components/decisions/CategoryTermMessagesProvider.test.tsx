// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import {
  type AbstractIntlMessages,
  NextIntlClientProvider,
  createTranslator,
  useTranslations,
} from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { i18nConfig } from '../../lib/i18n/config';
import messages from '../../lib/i18n/dictionaries/en.json';
import { CategoryTermMessagesProvider } from './CategoryTermMessagesProvider';
import categoryTermMessages from './categoryTermMessages.json';

const overlayByLocale: Record<string, AbstractIntlMessages | undefined> =
  categoryTermMessages;

/** A translator addressed by a path computed at runtime, as in `dictionaries.test.ts`. */
interface MessageLookup {
  rich(key: string, values?: Record<string, number>): ReactNode;
}

/** Dot-joined path and text of every message in a tree. */
const leavesOf = (
  tree: AbstractIntlMessages,
  prefix: Array<string> = [],
): Array<[string, string]> =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[[...prefix, key].join('.'), value]]
      : leavesOf(value, [...prefix, key]),
  );

const englishPaths = new Set(leavesOf(messages).map(([path]) => path));

// Every `{name}` argument a message references, set to 1, as
// `dictionaries.test.ts` does.
const argumentsIn = (message: string): Record<string, number> =>
  Object.fromEntries(
    [...message.matchAll(/\{\s*([A-Za-z0-9_]+)\s*[,}]/g)].map((match) => [
      match[1],
      1,
    ]),
  );

const overlayOf = (locale: string): AbstractIntlMessages => {
  const overlay = overlayByLocale[locale];
  if (!overlay) {
    throw new Error(`No category term messages for ${locale}`);
  }
  return overlay;
};

describe('categoryTermMessages', () => {
  it('has the same keys for every supported locale', () => {
    expect(Object.keys(overlayByLocale).sort()).toEqual(
      [...i18nConfig.locales].sort(),
    );

    const englishKeys = leavesOf(overlayOf('en')).map(([path]) => path);
    for (const locale of i18nConfig.locales) {
      expect(leavesOf(overlayOf(locale)).map(([path]) => path)).toEqual(
        englishKeys,
      );
    }
  });

  it.each(i18nConfig.locales)(
    'overrides only keys the dictionaries have, with messages that format in %s',
    (locale) => {
      const overlay = overlayOf(locale);
      const failures: Array<string> = [];
      const t: MessageLookup = createTranslator({
        locale,
        messages: overlay,
        onError: (error) => failures.push(error.message),
      });

      for (const [path, message] of leavesOf(overlay)) {
        expect(englishPaths.has(path), path).toBe(true);
        expect(t.rich(path, argumentsIn(message))).not.toBe(path);
      }

      expect(failures).toEqual([]);
    },
  );
});

describe('CategoryTermMessagesProvider', () => {
  afterEach(cleanup);

  const renderWithSlug = (decisionSlug: string | undefined) =>
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CategoryTermMessagesProvider decisionSlug={decisionSlug}>
          <DevelopLabels />
        </CategoryTermMessagesProvider>
      </NextIntlClientProvider>,
    );

  it('shows the district wording, and every other message unchanged, for the decision that calls its categories districts', () => {
    renderWithSlug('columbus');

    expect(screen.getByText('Districts')).toBeTruthy();
    expect(
      screen.getByText(messages.decisions.develop.statusColumn),
    ).toBeTruthy();
    expect(screen.queryByText('Categories')).toBeNull();
  });

  it.each([['another-decision'], [undefined]])(
    'shows the category wording for decision slug %s',
    (decisionSlug) => {
      renderWithSlug(decisionSlug);

      expect(screen.getByText('Categories')).toBeTruthy();
      expect(
        screen.getByText(messages.decisions.develop.statusColumn),
      ).toBeTruthy();
      expect(screen.queryByText('Districts')).toBeNull();
    },
  );
});

function DevelopLabels() {
  const t = useTranslations('decisions.develop');

  return (
    <>
      <span>{t('categoriesTab')}</span>
      <span>{t('statusColumn')}</span>
    </>
  );
}
