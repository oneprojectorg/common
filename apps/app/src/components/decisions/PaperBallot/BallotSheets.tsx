'use client';

import { logger } from '@op/logging/client';
import { NextIntlClientProvider } from 'next-intl';
import { Suspense, use, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { APP_TIME_ZONE, type Locale, getLocaleDirection } from '@/lib/i18n';

import { BallotSheet, type BallotSheetContent } from './BallotSheet';
import {
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_UNITS_PER_INCH,
} from './ballotSheetGeometry';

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
export const BallotSheets = (props: BallotSheetsProps) => {
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalTarget(document.body);

    // An unnamed @page rule applies to the whole document, so it exists only
    // while the sheets do. Safari does not support a named page.
    const pageRule = document.createElement('style');
    pageRule.dataset.ballotSheetPage = '';
    pageRule.textContent = PAGE_RULE;
    document.head.append(pageRule);

    return () => {
      pageRule.remove();
    };
  }, []);

  if (portalTarget === null) {
    return null;
  }

  return createPortal(
    <Suspense fallback={null}>
      <BallotSheetsInLocale {...props} />
    </Suspense>,
    portalTarget,
  );
};

const PAGE_RULE = `@page { size: ${BALLOT_SHEET_PAGE.width / BALLOT_SHEET_UNITS_PER_INCH}in ${BALLOT_SHEET_PAGE.height / BALLOT_SHEET_UNITS_PER_INCH}in; margin: 0; }`;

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
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);

  useEffect(() => {
    onReadyRef.current = onReady;
  });

  useEffect(() => {
    if (container === null) {
      return;
    }

    let isCurrent = true;

    void waitForBallotSheetAssets(container).then(() => {
      if (isCurrent) {
        onReadyRef.current();
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [container]);

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={APP_TIME_ZONE}
      onError={(error) => {
        logger.error('Paper ballot message error', { error });
      }}
    >
      <div
        ref={setContainer}
        className="ballot-sheets"
        lang={locale}
        dir={getLocaleDirection(locale)}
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
      </div>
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

/**
 * The sheets are not laid out on screen, so the browser has not fetched the
 * faces they use. This requests each face for the text that is set in it.
 */
const waitForBallotSheetAssets = async (container: HTMLElement) => {
  const textByFont = new Map<string, string>();

  for (const element of container.querySelectorAll<HTMLElement>('*')) {
    const text = [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('');

    if (text.trim() !== '') {
      const { fontStyle, fontWeight, fontSize, fontFamily } =
        getComputedStyle(element);
      const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;

      textByFont.set(font, (textByFont.get(font) ?? '') + text);
    }
  }

  const results = await Promise.allSettled([
    ...[...textByFont].map(([font, text]) => document.fonts.load(font, text)),
    ...[...container.querySelectorAll('img')].map((image) => image.decode()),
  ]);

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.warn('A paper ballot font or logo did not load', {
        error: result.reason,
      });
    }
  }

  await document.fonts.ready;
};
