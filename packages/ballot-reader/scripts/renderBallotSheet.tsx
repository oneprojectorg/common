/**
 * Renders the app's own `BallotSheet` to static HTML, with the app's
 * dictionaries. `generateFixtures.ts` bundles this file with esbuild against
 * the app's sources and modules, so it is not type-checked with the package.
 */
import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';

import { BallotSheet } from '../../../apps/app/src/components/decisions/PaperBallot/BallotSheet';
import arabic from '../../../apps/app/src/lib/i18n/dictionaries/ar.json';
import english from '../../../apps/app/src/lib/i18n/dictionaries/en.json';

export const renderBallotSheet = ({
  content,
  sheetNumber,
  decisionUrl,
  locale,
}: {
  content: Parameters<typeof BallotSheet>[0]['content'];
  sheetNumber: number;
  decisionUrl: string;
  locale: 'en' | 'ar';
}): string =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === 'ar' ? arabic : english}
      timeZone="UTC"
    >
      <BallotSheet
        content={content}
        sheetNumber={sheetNumber}
        logoUrl={null}
        decisionUrl={decisionUrl}
      />
    </NextIntlClientProvider>,
  );
