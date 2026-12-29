'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import {
  type CountedExternalBallotScans,
  type ExternalBallotScanSummary,
  MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL,
  nextCursor,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { Alert, AlertDescription, AlertTitle } from '@op/sense/Alert';
import { Badge, BadgeNumber } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Progress, ProgressLabel } from '@op/sense/Progress';
import { Skeleton } from '@op/sense/Skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { toast } from '@op/sense/Toast';
import { Suspense, useState } from 'react';
import {
  LuCamera,
  LuChevronDown,
  LuCircleAlert,
  LuImages,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';

import { PhaseEndingAlert } from './PhaseEndingAlert';
import { RejectedFilesAlert } from './RejectedFilesAlert';
import { ScanThumbnail } from './ScanPhoto';
import { ScanSidePanel } from './ScanSidePanel';
import {
  COUNT_REFUSAL_MESSAGE_KEYS,
  SCAN_STATUS_BADGES,
  SCAN_TABS,
  type ScanTab,
  UNCOUNTED_SCAN_STATUSES,
  getScanIssueMessageKeys,
  sumScanCounts,
} from './externalBallotScanCopy';
import { chunk } from './externalBallotUploadFiles';
import type { ExternalBallotUploadSource } from './externalBallotUploadFiles';
import { useTrackAddDialogOpened } from './paperBallotAnalytics';
import { CategoryText, FirstChoiceText, SheetNumberText } from './scanLabels';
import type { FileUpload } from './useExternalBallotUpload';
import { usePhotoPickers } from './usePhotoPickers';

type Refusal = CountedExternalBallotScans['refused'][number];

const TAB_LABEL_KEYS = {
  all: 'allTab',
  needsReview: 'needsReviewTab',
  ready: 'readyTab',
  notCounted: 'notCountedTab',
} as const satisfies Record<ScanTab, string>;

const isScanTab = (value: unknown): value is ScanTab =>
  typeof value === 'string' && Object.hasOwn(SCAN_TABS, value);

/**
 * Every photo of one upload as a list the admin reviews: what is still being
 * read, what needs a look, and what is ready, then counts the ready sheets in
 * one go. Full screen; a sheet opens beside the list.
 */
export const BulkUploadDialog = ({
  processInstanceId,
  importId,
  open,
  onOpenChange,
  uploads,
  isUploading,
  hasUploadFailed,
  rejectedCount,
  onPick,
}: {
  processInstanceId: string;
  importId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  uploads: FileUpload[];
  isUploading: boolean;
  hasUploadFailed: boolean;
  rejectedCount: number;
  onPick: (files: File[], source: ExternalBallotUploadSource) => void;
}) => {
  const t = useTranslations('paperBallot');

  useTrackAddDialogOpened({ processInstanceId, mode: 'bulk', isOpen: open });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:inset-0 sm:max-h-none sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:overflow-hidden sm:rounded-none sm:border-0">
        <DialogHeader>
          <DialogTitle>{t('addPaperBallotsTitle')}</DialogTitle>
        </DialogHeader>
        <APIErrorBoundary
          fallbacks={{
            default: () => (
              <div className="p-6">
                <ErrorMessage />
              </div>
            ),
          }}
        >
          <Suspense
            fallback={
              <div className="p-6">
                <Skeleton className="h-96 w-full" />
              </div>
            }
          >
            <BulkUploadSuspense
              processInstanceId={processInstanceId}
              importId={importId}
              uploads={uploads}
              isUploading={isUploading}
              hasUploadFailed={hasUploadFailed}
              rejectedCount={rejectedCount}
              onPick={onPick}
            />
          </Suspense>
        </APIErrorBoundary>
      </DialogContent>
    </Dialog>
  );
};

const BulkUploadSuspense = ({
  processInstanceId,
  importId,
  uploads,
  isUploading,
  hasUploadFailed,
  rejectedCount,
  onPick,
}: {
  processInstanceId: string;
  importId: string;
  uploads: FileUpload[];
  isUploading: boolean;
  hasUploadFailed: boolean;
  rejectedCount: number;
  onPick: (files: File[], source: ExternalBallotUploadSource) => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const utils = trpc.useUtils();
  const [tab, setTab] = useState<ScanTab>('all');
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null);
  const [refused, setRefused] = useState<Refusal[]>([]);
  const [isCounting, setIsCounting] = useState(false);
  const { openCamera, openLibrary, inputs } = usePhotoPickers(onPick);
  const [counts] = trpc.decision.getExternalBallotScanCounts.useSuspenseQuery({
    processInstanceId,
    importId,
  });
  const count = trpc.decision.countExternalBallotScans.useMutation();
  const { byStatus } = counts;
  const sheetCount = counts.total - (byStatus.removed ?? 0);
  const readingCount = sumScanCounts(byStatus, ['pending', 'reading']);
  const reviewCount = sumScanCounts(byStatus, SCAN_TABS.needsReview);
  const readyCount = byStatus.ready ?? 0;
  const countedCount = byStatus.counted ?? 0;
  const uncountedCount = sumScanCounts(byStatus, UNCOUNTED_SCAN_STATUSES);

  const countReady = async () => {
    setIsCounting(true);
    setRefused([]);

    try {
      const scanIds = await listAllScanIds((cursor) =>
        utils.decision.listExternalBallotScans.fetch({
          processInstanceId,
          importId,
          status: ['ready'],
          limit: MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL,
          cursor,
        }),
      );
      let countedTotal = 0;
      const refusedAll: Refusal[] = [];

      for (const run of chunk(
        scanIds,
        MAX_EXTERNAL_BALLOT_SCAN_FILES_PER_CALL,
      )) {
        const result = await count.mutateAsync({
          processInstanceId,
          scanIds: run,
        });
        countedTotal += result.counted.length;
        refusedAll.push(...result.refused);
      }

      void utils.decision.listProposals.invalidate();
      setRefused(refusedAll);

      if (countedTotal > 0) {
        toast.success(t('countedSuccess', { count: countedTotal }));
      }

      // What is left to do is in Needs review.
      if (reviewCount > 0 || refusedAll.length > 0) {
        setTab('needsReview');
      }
    } catch (error) {
      logger.error('Could not count the paper ballots', { error });
      toast.error(tShared('Something went wrong'));
    } finally {
      setIsCounting(false);
    }
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
        <UploadProgress
          uploads={uploads}
          isUploading={isUploading}
          hasFailed={hasUploadFailed}
        />
        <RejectedFilesAlert count={rejectedCount} />
        <PhaseEndingAlert
          processInstanceId={processInstanceId}
          uncountedCount={uncountedCount}
        />
        <div aria-live="polite">
          {readingCount > 0 ? (
            <Progress
              value={
                sheetCount === 0
                  ? 0
                  : ((sheetCount - readingCount) / sheetCount) * 100
              }
            >
              <ProgressLabel className="tabular-nums">
                {t('readingProgress', {
                  current: sheetCount - readingCount,
                  count: sheetCount,
                })}
              </ProgressLabel>
            </Progress>
          ) : (
            <p className="text-muted-foreground tabular-nums">
              {t('uploadSummary', { count: sheetCount, review: reviewCount })}
            </p>
          )}
        </div>
        <RefusedAlert refused={refused} />
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (isScanTab(value)) {
              setTab(value);
            }
          }}
        >
          <div className="max-w-full min-w-0 overflow-x-auto">
            <TabsList aria-label={t('uploadTabsLabel')}>
              {Object.entries(TAB_LABEL_KEYS).map(([value, key]) => (
                <TabsTrigger key={value} value={value}>
                  {t(key)}
                  <BadgeNumber variant="secondary" aria-live="polite">
                    {isScanTab(value)
                      ? sumScanCounts(byStatus, SCAN_TABS[value])
                      : 0}
                  </BadgeNumber>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {/* One panel, always the active one: the list refetches in place. */}
          <TabsContent value={tab}>
            <APIErrorBoundary fallbacks={{ default: () => <ErrorMessage /> }}>
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <ScanTable
                  processInstanceId={processInstanceId}
                  importId={importId}
                  tab={tab}
                  onSelect={setSelectedScanId}
                />
              </Suspense>
            </APIErrorBoundary>
          </TabsContent>
        </Tabs>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t bg-muted px-6 py-4">
        <div aria-live="polite" className="me-auto flex flex-col tabular-nums">
          <p className="font-strong">
            {t('readyToCount', { count: readyCount })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('reviewAndCountedSummary', {
              review: reviewCount,
              counted: countedCount,
            })}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline">
                {t('addPhotosAction')}
                <LuChevronDown data-icon="inline-end" aria-hidden />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={openCamera}>
              <LuCamera aria-hidden />
              {t('takePhotoOption')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={openLibrary}>
              <LuImages aria-hidden />
              {t('choosePhotosOption')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          disabled={readyCount === 0 || isCounting}
          loading={isCounting}
          onClick={() => void countReady()}
        >
          {t('countBallotsAction', { count: readyCount })}
        </Button>
        {inputs}
      </div>
      <ScanSidePanel
        processInstanceId={processInstanceId}
        scanId={selectedScanId}
        onClose={() => setSelectedScanId(null)}
      />
    </>
  );
};

const UploadProgress = ({
  uploads,
  isUploading,
  hasFailed,
}: {
  uploads: FileUpload[];
  isUploading: boolean;
  hasFailed: boolean;
}) => {
  const t = useTranslations('paperBallot');
  const doneCount = uploads.filter((upload) => upload.isDone).length;

  return (
    <div aria-live="polite" className="contents">
      {hasFailed ? (
        <Alert variant="destructive" role="note">
          <LuCircleAlert aria-hidden />
          <AlertDescription>{t('uploadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {isUploading ? (
        <>
          <Progress
            value={
              (uploads.reduce((sum, upload) => sum + upload.progress, 0) /
                Math.max(uploads.length, 1)) *
              100
            }
          >
            <ProgressLabel className="tabular-nums">
              {t('uploadingPhotos', {
                current: doneCount,
                count: uploads.length,
              })}
            </ProgressLabel>
          </Progress>
          <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto text-sm text-muted-foreground">
            {uploads.map((upload) => (
              <li key={upload.id} className="flex items-center gap-3">
                <span
                  dir="auto"
                  className="min-w-0 flex-1 truncate ltr:text-left rtl:text-right"
                >
                  {upload.name}
                </span>
                <span className="tabular-nums">
                  {t('uploadPercent', { progress: upload.progress })}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
};

const RefusedAlert = ({ refused }: { refused: Refusal[] }) => {
  const t = useTranslations('paperBallot');
  const byReason = new Map<Refusal['reason'], number>();
  for (const { reason } of refused) {
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
  }

  return (
    <div role="status" className="contents">
      {refused.length > 0 ? (
        <Alert variant="destructive" role="note">
          <LuCircleAlert aria-hidden />
          <AlertTitle>
            {t('notCountedTitle', { count: refused.length })}
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-4">
              {[...byReason].map(([reason, reasonCount]) => (
                <li key={reason}>
                  {t('refusalLine', {
                    count: reasonCount,
                    reason: t(COUNT_REFUSAL_MESSAGE_KEYS[reason]),
                  })}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
};

const ScanTable = ({
  processInstanceId,
  importId,
  tab,
  onSelect,
}: {
  processInstanceId: string;
  importId: string;
  tab: ScanTab;
  onSelect: (scanId: string) => void;
}) => {
  const t = useTranslations('paperBallot');
  const [data, { fetchNextPage, hasNextPage, isFetchingNextPage }] =
    trpc.decision.listExternalBallotScans.useSuspenseInfiniteQuery(
      { processInstanceId, importId, status: [...SCAN_TABS[tab]] },
      { getNextPageParam: nextCursor },
    );
  const scans = data.pages.flatMap((page) => page.items);

  if (scans.length === 0) {
    return (
      <p className="py-8 text-center text-muted-foreground">
        {t('noBallotsInTab')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('sheetColumn')}</TableHead>
            <TableHead>{t('categoryLabel')}</TableHead>
            <TableHead>{t('firstChoiceColumn')}</TableHead>
            <TableHead>{t('statusColumn')}</TableHead>
            <TableHead>{t('issuesColumn')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {scans.map((scan) => (
            <ScanRow key={scan.id} scan={scan} onSelect={onSelect} />
          ))}
        </TableBody>
      </Table>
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
    </div>
  );
};

const ScanRow = ({
  scan,
  onSelect,
}: {
  scan: ExternalBallotScanSummary;
  onSelect: (scanId: string) => void;
}) => {
  const t = useTranslations('paperBallot');
  const badge = SCAN_STATUS_BADGES[scan.status];

  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-3">
          <ScanThumbnail src={scan.imageUrl} />
          <Button
            variant="link"
            size="inline"
            className="tabular-nums"
            onClick={() => onSelect(scan.id)}
          >
            <SheetNumberText ballotNumber={scan.ballotNumber} />
          </Button>
        </div>
      </TableCell>
      <TableCell>
        <CategoryText categoryName={scan.categoryName} />
      </TableCell>
      <TableCell className="whitespace-normal">
        <FirstChoiceText firstChoice={scan.firstChoice} />
      </TableCell>
      <TableCell>
        <Badge variant={badge.variant}>{t(badge.key)}</Badge>
      </TableCell>
      <TableCell className="text-sm whitespace-normal text-muted-foreground">
        {getScanIssueMessageKeys(scan)
          .map((key) => t(key))
          .join(' ')}
      </TableCell>
    </TableRow>
  );
};

/** Every id of a paginated scan list, page after page. */
const listAllScanIds = async (
  fetchPage: (
    cursor: string | undefined,
  ) => Promise<{ items: { id: string }[]; next: string | null }>,
) => {
  const ids: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await fetchPage(cursor);
    ids.push(...page.items.map((item) => item.id));
    cursor = page.next ?? undefined;
  } while (cursor);

  return ids;
};
