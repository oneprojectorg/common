'use client';

import { logger } from '@op/logging/client';
import { NextIntlClientProvider } from 'next-intl';
import { type ReactNode, use } from 'react';

import { APP_TIME_ZONE, type Locale } from '@/lib/i18n';

type PaperBallotMessages = Pick<
  typeof import('@/lib/i18n/dictionaries/en.json'),
  'paperBallot'
>;

/**
 * Gives a sheet its strings in the language of the ballot, which can differ
 * from the language of the page. It suspends while the dictionary loads.
 */
export const BallotSheetLocaleProvider = ({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) => {
  const messages = use(getPaperBallotMessages(locale));

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={APP_TIME_ZONE}
      onError={(error) => {
        logger.error('Paper ballot message error', { error });
      }}
    >
      {children}
    </NextIntlClientProvider>
  );
};

const messagesByLocale = new Map<Locale, Promise<PaperBallotMessages>>();

/** One cached promise for each locale, so `use` gets a stable value. */
const getPaperBallotMessages = (
  locale: Locale,
): Promise<PaperBallotMessages> => {
  const cached = messagesByLocale.get(locale);

  if (cached) {
    return cached;
  }

  const loading: Promise<PaperBallotMessages> = import(
    `../../../lib/i18n/dictionaries/${locale}.json`
  ).then((dictionary: { default: PaperBallotMessages }) => ({
    paperBallot: dictionary.default.paperBallot,
  }));

  messagesByLocale.set(locale, loading);
  // A load that failed is not kept, so the next print asks for the file again.
  loading.catch(() => {
    messagesByLocale.delete(locale);
  });

  return loading;
};
