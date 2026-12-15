'use client';

import { logger } from '@op/logging/client';
import { PrintDocument } from '@op/sense/Print';
import { NextIntlClientProvider } from 'next-intl';
import { Suspense, use } from 'react';

import { APP_TIME_ZONE, type Locale, getLocaleDirection } from '@/lib/i18n';

import { BallotSheet, type BallotSheetContent } from './BallotSheet';
import { BALLOT_SHEET_PAGE } from './ballotSheetGeometry';

export interface BallotSheetsProps {
  content: BallotSheetContent;
  /** Number printed on the first sheet; each next sheet adds one. */
  firstSheetNumber: number;
  count: number;
  /** Null prints no logo. */
  logoUrl: string | null;
  /** Absolute URL that the code on every sheet links to. */
  decisionUrl: string;
  /** Language of the sheets. It can differ from the language of the page. */
  locale: Locale;
  /** Called one time after mount, when the fonts, the logo and the codes are ready to print. */
  onReady: () => void;
}

/**
 * The sheets of one print: hidden on screen, and the only content of the page
 * in print. It does not open the print dialog; the caller does, after `onReady`.
 */
export const BallotSheets = (props: BallotSheetsProps) => (
  // Outside the document: it reports ready for the content it mounts with.
  <Suspense fallback={null}>
    <BallotSheetsInLocale {...props} />
  </Suspense>
);

type PaperBallotMessages = Pick<
  typeof import('@/lib/i18n/dictionaries/en.json'),
  'paperBallot'
>;

const BallotSheetsInLocale = ({
  content,
  firstSheetNumber,
  count,
  logoUrl,
  decisionUrl,
  locale,
  onReady,
}: BallotSheetsProps) => {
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
      <PrintDocument
        pageSize={BALLOT_SHEET_PAGE}
        lang={locale}
        dir={getLocaleDirection(locale)}
        onReady={onReady}
        onAssetError={(error) => {
          logger.warn('A paper ballot font or logo did not load', { error });
        }}
      >
        {Array.from({ length: count }, (_, index) => (
          <BallotSheet
            key={firstSheetNumber + index}
            content={content}
            sheetNumber={firstSheetNumber + index}
            logoUrl={logoUrl}
            decisionUrl={decisionUrl}
          />
        ))}
      </PrintDocument>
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

  return loading;
};
