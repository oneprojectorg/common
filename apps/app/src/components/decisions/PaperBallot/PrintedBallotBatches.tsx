'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { formatDate } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { ExternalBallotBatchListItem } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import { type ReactNode, Suspense, useCallback, useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';
import { localeDisplayNames } from '@/components/LocaleChooser';

import { usePaperBallots } from './PaperBallotsProvider';
import { canPrintBallots } from './ballotPrintOptions';
import { formatBallotSheetNumber } from './ballotSheetNumber';

/**
 * The batches of paper ballots a decision has printed, newest first, with the
 * action to print more. It renders nothing outside a `PaperBallotsProvider`
 * that allows paper ballots.
 */
export const PrintedBallotBatches = () => {
  const paperBallots = usePaperBallots();

  if (!paperBallots) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => <ErrorMessage /> }}>
      <Suspense fallback={<Skeleton className="h-40 w-full" />}>
        <PrintedBallotBatchesSuspense
          processInstanceId={paperBallots.processInstanceId}
          firstPrintedSheetNumber={paperBallots.firstPrintedSheetNumber}
          onPrint={paperBallots.openPrintDialog}
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const PrintedBallotBatchesSuspense = ({
  processInstanceId,
  firstPrintedSheetNumber,
  onPrint,
}: {
  processInstanceId: string;
  /** A batch numbered from here on was printed from this page. */
  firstPrintedSheetNumber: number | null;
  onPrint: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const headingId = useId();
  const [options] = trpc.decision.getExternalBallotOptions.useSuspenseQuery({
    processInstanceId,
  });
  const [data, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.decision.listExternalBallotBatches.useSuspenseInfiniteQuery(
      { processInstanceId },
      { getNextPageParam: nextCursor },
    );
  const loadNextPage = useCallback(() => {
    void fetchNextPage();
  }, [fetchNextPage]);
  const { ref: nextPageRef, shouldShowTrigger } =
    useInfiniteScroll<HTMLLIElement>(loadNextPage, {
      hasNextPage,
      isFetchingNextPage,
    });
  const batches = data.pages.flatMap((page) => page.items);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex min-h-11 items-center justify-between gap-3">
        {/* Every sheet number below the next one belongs to a printed batch. */}
        <Header2
          id={headingId}
          className="text-label font-normal"
          aria-live="polite"
        >
          {t('printedCountHeading', { count: options.nextBallotNumber - 1 })}
        </Header2>
        {canPrintBallots(options) ? (
          <Button variant="outline" size="sm" onClick={onPrint}>
            {t('printNewBallotsAction')}
          </Button>
        ) : null}
      </div>
      <ul className="border-t">
        {batches.map((batch) => (
          <BallotBatchRow
            key={batch.id}
            batch={batch}
            isNew={
              firstPrintedSheetNumber !== null &&
              batch.firstBallotNumber >= firstPrintedSheetNumber
            }
          />
        ))}
        {shouldShowTrigger ? <li ref={nextPageRef} aria-hidden /> : null}
      </ul>
    </section>
  );
};

const BallotBatchRow = ({
  batch,
  isNew,
}: {
  batch: ExternalBallotBatchListItem;
  isNew: boolean;
}) => {
  const t = useTranslations('paperBallot');
  const pageLocale = useLocale();
  const sheetCount = getSheetCount(batch);
  const summary = {
    language: displayNameByLocale[batch.locale] ?? batch.locale,
    date: formatDate(batch.createdAt, pageLocale, PRINTED_DATE_FORMAT),
  };

  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-6 gap-y-2 border-b py-3',
        isNew && 'animate-row-added motion-reduce:animate-none',
      )}
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col">
        <p className="tabular-nums">
          {t('sheetRange', {
            count: sheetCount,
            first: formatBallotSheetNumber(batch.firstBallotNumber),
            last: formatBallotSheetNumber(batch.lastBallotNumber),
          })}
        </p>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {batch.categoryName === null
            ? t('batchSummary', summary)
            : t.rich('batchSummaryWithCategory', {
                ...summary,
                category: batch.categoryName,
                bdi: isolate,
              })}
        </p>
      </div>
      <p className="text-sm text-muted-foreground tabular-nums">
        {t('batchCountedCount', {
          counted: batch.countedCount,
          count: sheetCount,
        })}
      </p>
    </li>
  );
};

const PRINTED_DATE_FORMAT = { month: 'short', day: 'numeric' } as const;

// Typed by `string`: a stored locale can be one the app no longer supports.
const displayNameByLocale: Partial<Record<string, string>> = localeDisplayNames;

const isolate = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

const getSheetCount = ({
  firstBallotNumber,
  lastBallotNumber,
}: Pick<
  ExternalBallotBatchListItem,
  'firstBallotNumber' | 'lastBallotNumber'
>) => lastBallotNumber - firstBallotNumber + 1;
