'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { formatDate } from '@/utils/formatting';
import { trpc } from '@op/api/client';
import type { ExternalBallotBatchSummary } from '@op/api/encoders';
import { nextCursor } from '@op/common/client';
import { APP_NAME } from '@op/core';
import { useInfiniteScroll } from '@op/hooks';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import {
  type ReactNode,
  Suspense,
  useCallback,
  useId,
  useRef,
  useState,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';
import { localeDisplayNames } from '@/components/LocaleChooser';

import { usePaperBallots } from './PaperBallotsProvider';
import { canPrintBallots } from './ballotPrintOptions';
import { formatBallotSheetNumber } from './ballotSheetNumber';

/**
 * The batches of paper ballots a decision has printed, newest first, with the
 * actions to print more and to void a batch. It renders nothing outside a
 * `PaperBallotsProvider` that allows paper ballots.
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
          onPrint={paperBallots.openPrintDialog}
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const PrintedBallotBatchesSuspense = ({
  processInstanceId,
  onPrint,
}: {
  processInstanceId: string;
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
  // A batch numbered from here on was printed while this list was open.
  const [firstNewSheetNumber] = useState(options.nextBallotNumber);
  const [voidBatchId, setVoidBatchId] = useState<string | null>(null);
  const [isVoidDialogOpen, setIsVoidDialogOpen] = useState(false);

  const batches = data.pages.flatMap((page) => page.items);
  const voidBatch = batches.find(
    ({ id, voidedAt }) => id === voidBatchId && voidedAt === null,
  );

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex min-h-11 items-center justify-between gap-3">
        {/* Every sheet number below the next one belongs to a printed batch. */}
        <Header2 id={headingId} className="text-label font-normal">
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
            isNew={batch.firstBallotNumber >= firstNewSheetNumber}
            onVoid={() => {
              setVoidBatchId(batch.id);
              setIsVoidDialogOpen(true);
            }}
          />
        ))}
        {shouldShowTrigger ? <li ref={nextPageRef} aria-hidden /> : null}
      </ul>
      <VoidBallotBatchDialog
        batch={voidBatch}
        open={isVoidDialogOpen && voidBatch !== undefined}
        onOpenChange={setIsVoidDialogOpen}
      />
    </section>
  );
};

const BallotBatchRow = ({
  batch,
  isNew,
  onVoid,
}: {
  batch: ExternalBallotBatchSummary;
  isNew: boolean;
  onVoid: () => void;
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
        <p className="truncate text-sm text-muted-foreground">
          {batch.categoryName === null
            ? t('batchSummary', summary)
            : t.rich('batchSummaryWithCategory', {
                ...summary,
                category: batch.categoryName,
                bdi: isolate,
              })}
        </p>
      </div>
      {batch.voidedAt === null ? (
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={onVoid}>
            {t('voidUnusedAction')}
          </Button>
        </div>
      ) : (
        <p className="shrink-0 text-sm whitespace-nowrap text-muted-foreground">
          {t('voidedCount', { count: sheetCount })}
        </p>
      )}
    </li>
  );
};

const VoidBallotBatchDialog = ({
  batch,
  open,
  onOpenChange,
}: {
  /** Undefined when no batch is chosen, or the chosen one is voided or gone. */
  batch: ExternalBallotBatchSummary | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const popupRef = useRef<HTMLDivElement>(null);
  const voidBatch = trpc.decision.voidExternalBallotBatch.useMutation({
    onSuccess: (voided) => {
      onOpenChange(false);
      toast.success(t('voidedSuccess', { count: getSheetCount(voided) }));
    },
    onError: (error) => {
      logger.error('Could not void the paper ballot batch', { error });
      toast.error(tShared('Something went wrong'));
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popupRef}
        // The dialog takes focus, not its first button.
        initialFocus={popupRef}
        className="sm:w-130 sm:max-w-dialog"
      >
        {batch ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {t('voidDialogTitle', { count: getSheetCount(batch) })}
              </DialogTitle>
              <DialogDescription>
                {t('voidDialogDescription', {
                  appName: APP_NAME,
                  count: getSheetCount(batch),
                  first: formatBallotSheetNumber(batch.firstBallotNumber),
                  last: formatBallotSheetNumber(batch.lastBallotNumber),
                })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-3">
              <Button
                variant="outline"
                disabled={voidBatch.isPending}
                onClick={() => onOpenChange(false)}
              >
                {tShared('Cancel')}
              </Button>
              <Button
                variant="destructive"
                loading={voidBatch.isPending}
                onClick={() => voidBatch.mutate({ batchId: batch.id })}
              >
                {t('voidSheetsAction')}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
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
  ExternalBallotBatchSummary,
  'firstBallotNumber' | 'lastBallotNumber'
>) => lastBallotNumber - firstBallotNumber + 1;
