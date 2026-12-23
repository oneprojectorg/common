'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { type ExternalBallotScanSummary, nextCursor } from '@op/common/client';
import { Alert, AlertAction, AlertTitle } from '@op/sense/Alert';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@op/sense/Empty';
import { Header2 } from '@op/sense/Header';
import { Skeleton } from '@op/sense/Skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { ToggleGroup, ToggleGroupItem } from '@op/sense/ToggleGroup';
import { useLocale } from 'next-intl';
import { Suspense, useId, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';

import { usePaperBallots } from './PaperBallotsProvider';
import { PhaseEndingAlert } from './PhaseEndingAlert';
import { PrintedBallotBatches } from './PrintedBallotBatches';
import { ScanThumbnail } from './ScanPhoto';
import {
  SCAN_STATUS_BADGES,
  SCAN_TABS,
  UNCOUNTED_SCAN_STATUSES,
  sumScanCounts,
} from './externalBallotScanCopy';
import { CategoryText, FirstChoiceText, SheetNumberText } from './scanLabels';

type PaperBallotsView = 'counted' | 'printed';

const isView = (value: unknown): value is PaperBallotsView =>
  value === 'counted' || value === 'printed';

/**
 * The "Paper ballots" tab: the sheets counted so far, and the batches
 * printed. It renders nothing outside a `PaperBallotsProvider` that allows
 * paper ballots.
 */
export const PaperBallotsPanel = () => {
  const t = useTranslations('paperBallot');
  const paperBallots = usePaperBallots();
  const [view, setView] = useState<PaperBallotsView>('counted');

  if (!paperBallots) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        variant="outline"
        spacing={0}
        aria-label={t('paperBallotsViewLabel')}
        value={[view]}
        onValueChange={(value) => {
          const [next] = value;
          if (isView(next)) {
            setView(next);
          }
        }}
      >
        <ToggleGroupItem value="counted">{t('countedView')}</ToggleGroupItem>
        <ToggleGroupItem value="printed">{t('printedView')}</ToggleGroupItem>
      </ToggleGroup>
      {view === 'counted' ? (
        <APIErrorBoundary fallbacks={{ default: () => <ErrorMessage /> }}>
          <Suspense fallback={<Skeleton className="h-40 w-full" />}>
            <CountedBallotsSuspense
              processInstanceId={paperBallots.processInstanceId}
              onAdd={paperBallots.openAddDialog}
            />
          </Suspense>
        </APIErrorBoundary>
      ) : (
        <PrintedBallotBatches />
      )}
    </div>
  );
};

const CountedBallotsSuspense = ({
  processInstanceId,
  onAdd,
}: {
  processInstanceId: string;
  onAdd: (openImportId: string | null) => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const headingId = useId();
  const [[counts, options, openImport]] = trpc.useSuspenseQueries((t) => [
    t.decision.getExternalBallotScanCounts({ processInstanceId }),
    t.decision.getExternalBallotOptions({ processInstanceId }),
    t.decision.getOpenExternalBallotImport({ processInstanceId }),
  ]);
  const [data, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.decision.listExternalBallotScans.useSuspenseInfiniteQuery(
      { processInstanceId, status: ['counted'] },
      { getNextPageParam: nextCursor },
    );
  const scans = data.pages.flatMap((page) => page.items);
  const { byStatus } = counts;
  const countedCount = byStatus.counted ?? 0;
  const reviewCount = sumScanCounts(byStatus, SCAN_TABS.needsReview);
  const uncountedCount = sumScanCounts(byStatus, UNCOUNTED_SCAN_STATUSES);
  const canAdd = options.blocker === null;
  const openAdd = () => onAdd(openImport?.id ?? null);

  if (counts.total === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>{t('noPaperBallotsTitle')}</EmptyTitle>
          <EmptyDescription>{t('noPaperBallotsDescription')}</EmptyDescription>
        </EmptyHeader>
        {canAdd ? (
          <EmptyContent>
            <Button onClick={openAdd}>{t('addPaperBallotsAction')}</Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <PhaseEndingAlert
        processInstanceId={processInstanceId}
        uncountedCount={uncountedCount}
      />
      <div aria-live="polite" className="contents">
        {reviewCount > 0 ? (
          <Alert variant="warning" role="note">
            <LuCircleAlert aria-hidden />
            <AlertTitle>
              {t('stillNeedReview', { count: reviewCount })}
            </AlertTitle>
            <AlertAction>
              <Button size="sm" variant="outline" onClick={openAdd}>
                {tShared('Review')}
              </Button>
            </AlertAction>
          </Alert>
        ) : null}
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <Header2
          id={headingId}
          className="text-label font-normal"
          aria-live="polite"
        >
          {t('countedHeading', { count: countedCount })}
        </Header2>
        {canAdd ? (
          <Button variant="outline" size="sm" onClick={openAdd}>
            {t('addPaperBallotsAction')}
          </Button>
        ) : null}
      </div>
      {scans.length > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('sheetColumn')}</TableHead>
              <TableHead>{t('categoryLabel')}</TableHead>
              <TableHead>{t('firstChoiceColumn')}</TableHead>
              <TableHead>{t('addedColumn')}</TableHead>
              <TableHead>{t('statusColumn')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {scans.map((scan) => (
              <CountedBallotRow key={scan.id} scan={scan} />
            ))}
          </TableBody>
        </Table>
      ) : null}
      {hasNextPage ? (
        <Button
          variant="outline"
          className="self-center"
          loading={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {t('showMoreBallots')}
        </Button>
      ) : null}
    </section>
  );
};

const CountedBallotRow = ({ scan }: { scan: ExternalBallotScanSummary }) => {
  const t = useTranslations('paperBallot');
  const locale = useLocale();
  const badge = SCAN_STATUS_BADGES[scan.status];

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-3 tabular-nums">
          <ScanThumbnail src={scan.imageUrl} />
          <SheetNumberText ballotNumber={scan.ballotNumber} />
        </div>
      </TableCell>
      <TableCell>
        <CategoryText categoryName={scan.categoryName} />
      </TableCell>
      <TableCell className="whitespace-normal">
        <FirstChoiceText firstChoice={scan.firstChoice} />
      </TableCell>
      <TableCell className="text-muted-foreground">
        {scan.createdAt
          ? new Date(scan.createdAt).toLocaleString(locale, ADDED_FORMAT)
          : null}
      </TableCell>
      <TableCell>
        <Badge variant={badge.variant}>{t(badge.key)}</Badge>
      </TableCell>
    </TableRow>
  );
};

const ADDED_FORMAT: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};
