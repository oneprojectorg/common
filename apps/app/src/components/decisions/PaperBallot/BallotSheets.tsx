'use client';

import { logger } from '@op/logging/client';
import { PrintDocument } from '@op/sense/Print';
import { Suspense } from 'react';

import { type Locale, getLocaleDirection } from '@/lib/i18n';

import { BallotSheet, type BallotSheetContent } from './BallotSheet';
import { BallotSheetLocaleProvider } from './BallotSheetLocaleProvider';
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

const BallotSheetsInLocale = ({
  content,
  firstSheetNumber,
  count,
  logoUrl,
  decisionUrl,
  locale,
  onReady,
}: BallotSheetsProps) => (
  <BallotSheetLocaleProvider locale={locale}>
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
  </BallotSheetLocaleProvider>
);
