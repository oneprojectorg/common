'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ExternalBallotScanDetail } from '@op/common/client';
import { Alert, AlertDescription } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Progress, ProgressLabel } from '@op/sense/Progress';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { type ReactNode, Suspense, useState } from 'react';
import { LuCircleAlert, LuCircleCheck } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';

import { ReadingFields } from './ReadingFields';
import { ScanPhoto } from './ScanPhoto';
import { ScanStatusAlert } from './ScanStatusAlert';
import { formatBallotSheetNumber } from './ballotSheetNumber';
import {
  COUNT_REFUSAL_MESSAGE_KEYS,
  isScanReading,
} from './externalBallotScanCopy';
import type { ExternalBallotUploadSource } from './externalBallotUploadFiles';
import {
  useTrackAddDialogOpened,
  useTrackReviewOpened,
} from './paperBallotAnalytics';
import { useSheetHeading } from './scanLabels';
import type { FileUpload } from './useExternalBallotUpload';
import { usePhotoPickers } from './usePhotoPickers';
import { type CountRefusal, useScanReview } from './useScanReview';

export interface SinglePhoto {
  /** The photo as taken, shown until the straightened sheet is read. */
  previewUrl: string;
  /** Null while the photo uploads. */
  scanId: string | null;
}

interface CountedSheet {
  ballotNumber: number | null;
  categoryName: string | null;
}

/**
 * One ballot from the camera: the photo beside its reading, which the admin
 * checks and counts, then takes the next photo.
 */
export const SinglePhotoDialog = ({
  processInstanceId,
  open,
  onOpenChange,
  photo,
  uploads,
  hasUploadFailed,
  onPick,
}: {
  processInstanceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  photo: SinglePhoto;
  uploads: FileUpload[];
  hasUploadFailed: boolean;
  /** A new photo from the camera: the next ballot, or a retake. */
  onPick: (files: File[], source: ExternalBallotUploadSource) => void;
}) => {
  const t = useTranslations('paperBallot');
  const [counted, setCounted] = useState<CountedSheet | null>(null);
  const { openCamera, inputs } = usePhotoPickers((files, source) => {
    setCounted(null);
    onPick(files, source);
  });
  const remove = trpc.decision.removeExternalBallotScan.useMutation();

  useTrackAddDialogOpened({ processInstanceId, mode: 'single', isOpen: open });

  // The photo is replaced; the one it replaces stays in the upload as removed.
  const retake = (scan: ExternalBallotScanDetail | null) => {
    if (scan && scan.status !== 'counted') {
      remove.mutate({ scanId: scan.id });
    }

    openCamera();
  };

  let body: ReactNode;
  if (counted) {
    body = (
      <CountedSheetScreen
        sheet={counted}
        onDone={() => onOpenChange(false)}
        onTakeAnother={openCamera}
      />
    );
  } else if (hasUploadFailed) {
    body = (
      <SinglePhotoLayout
        photo={<ScanPhoto src={photo.previewUrl} ballotNumber={null} />}
        footer={
          <Button onClick={() => retake(null)}>{t('retakeAction')}</Button>
        }
      >
        <Alert variant="destructive" role="note">
          <LuCircleAlert aria-hidden />
          <AlertDescription>{t('uploadFailed')}</AlertDescription>
        </Alert>
      </SinglePhotoLayout>
    );
  } else if (photo.scanId === null) {
    body = (
      <SinglePhotoLayout
        photo={<ScanPhoto src={photo.previewUrl} ballotNumber={null} />}
      >
        <Progress value={Math.round((uploads[0]?.progress ?? 0) * 100)}>
          <ProgressLabel>{t('uploadingPhoto')}</ProgressLabel>
        </Progress>
      </SinglePhotoLayout>
    );
  } else {
    body = (
      <APIErrorBoundary fallbacks={{ default: () => <ErrorMessage /> }}>
        <Suspense
          fallback={<ReadingPlaceholder previewUrl={photo.previewUrl} />}
        >
          <SingleScanSuspense
            processInstanceId={processInstanceId}
            scanId={photo.scanId}
            previewUrl={photo.previewUrl}
            onRetake={retake}
            onCounted={(sheet, takeNext) => {
              setCounted(sheet);
              if (takeNext) {
                openCamera();
              }
            }}
          />
        </Suspense>
      </APIErrorBoundary>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:w-220 sm:max-w-dialog">
        {body}
        {inputs}
      </DialogContent>
    </Dialog>
  );
};

const SinglePhotoLayout = ({
  photo,
  heading,
  children,
  footer,
}: {
  photo: ReactNode;
  heading?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const t = useTranslations('paperBallot');

  return (
    <>
      <DialogHeader>
        {heading ?? <DialogTitle>{t('addPaperBallotsTitle')}</DialogTitle>}
      </DialogHeader>
      <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto p-6 sm:grid-cols-2">
        {photo}
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
      {footer ? <DialogFooter className="gap-3">{footer}</DialogFooter> : null}
    </>
  );
};

const ReadingPlaceholder = ({ previewUrl }: { previewUrl: string }) => {
  const t = useTranslations('paperBallot');

  return (
    <SinglePhotoLayout
      photo={<ScanPhoto src={previewUrl} ballotNumber={null} />}
    >
      <p aria-live="polite" className="text-muted-foreground">
        {t('readingBallot')}
      </p>
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-24 w-full" />
    </SinglePhotoLayout>
  );
};

const SingleScanSuspense = ({
  processInstanceId,
  scanId,
  previewUrl,
  onRetake,
  onCounted,
}: {
  processInstanceId: string;
  scanId: string;
  previewUrl: string;
  onRetake: (scan: ExternalBallotScanDetail) => void;
  onCounted: (sheet: CountedSheet, takeNext: boolean) => void;
}) => {
  // The status arrives by realtime: the reading workflow publishes on the
  // scans channel this query listens to.
  const [scan] = trpc.decision.getExternalBallotScan.useSuspenseQuery({
    scanId,
  });
  const [options] = trpc.decision.getExternalBallotOptions.useSuspenseQuery({
    processInstanceId,
  });
  const isRead = !isScanReading(scan.status);

  useTrackReviewOpened({ processInstanceId, scan: isRead ? scan : null });

  if (!isRead) {
    return <ReadingPlaceholder previewUrl={previewUrl} />;
  }

  return (
    <SingleScanReview
      key={scan.id}
      processInstanceId={processInstanceId}
      scan={scan}
      categories={options.categories}
      previewUrl={previewUrl}
      onRetake={() => onRetake(scan)}
      onCounted={onCounted}
    />
  );
};

const SingleScanReview = ({
  processInstanceId,
  scan,
  categories,
  previewUrl,
  onRetake,
  onCounted,
}: {
  processInstanceId: string;
  scan: ExternalBallotScanDetail;
  categories: { id: string; name: string }[];
  previewUrl: string;
  onRetake: () => void;
  onCounted: (sheet: CountedSheet, takeNext: boolean) => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const review = useScanReview({
    processInstanceId,
    scan,
    hasCategories: categories.length > 0,
  });
  const [refusal, setRefusal] = useState<CountRefusal | null>(null);

  const count = async (takeNext: boolean) => {
    setRefusal(null);
    const outcome = await review.countScan();

    if (outcome.status === 'counted') {
      onCounted(
        {
          ballotNumber: review.draft.sheetNumber
            ? Number(review.draft.sheetNumber)
            : scan.ballotNumber,
          categoryName:
            categories.find(({ id }) => id === review.draft.categoryId)?.name ??
            scan.categoryName,
        },
        takeNext,
      );
    } else if (outcome.status === 'refused') {
      setRefusal(outcome.reason);
    } else {
      toast.error(tShared('Something went wrong'));
    }
  };

  const canCount = review.problems.length === 0 && !review.isPending;

  return (
    <SinglePhotoLayout
      photo={
        <ScanPhoto
          src={scan.imageUrl ?? previewUrl}
          ballotNumber={scan.ballotNumber}
        />
      }
      heading={<ScanHeading scan={scan} />}
      footer={
        <>
          <Button
            variant="outline"
            className="sm:me-auto"
            disabled={review.isPending}
            onClick={onRetake}
          >
            {t('retakeAction')}
          </Button>
          <Button
            variant="outline"
            disabled={!canCount}
            onClick={() => void count(false)}
          >
            {t('countAndFinishAction')}
          </Button>
          <Button
            disabled={!canCount}
            loading={review.isPending}
            onClick={() => void count(true)}
          >
            {t('countAndTakeNextAction')}
          </Button>
        </>
      }
    >
      <ScanStatusAlert scan={scan} problems={review.problems} />
      <div role="status" className="contents">
        {refusal ? (
          <Alert variant="destructive" role="note">
            <LuCircleAlert aria-hidden />
            <AlertDescription>
              {t(COUNT_REFUSAL_MESSAGE_KEYS[refusal])}
            </AlertDescription>
          </Alert>
        ) : null}
      </div>
      <ReadingFields
        scan={scan}
        categories={categories}
        draft={review.draft}
        problems={review.problems}
        onChange={review.setDraft}
      />
    </SinglePhotoLayout>
  );
};

/** "Sheet 000127" over the category of its batch. */
const ScanHeading = ({ scan }: { scan: ExternalBallotScanDetail }) => {
  const heading = useSheetHeading(scan.ballotNumber);

  return (
    <>
      <DialogTitle className="tabular-nums">{heading}</DialogTitle>
      {scan.categoryName ? (
        <DialogDescription>
          <bdi>{scan.categoryName}</bdi>
        </DialogDescription>
      ) : null}
    </>
  );
};

const CountedSheetScreen = ({
  sheet,
  onDone,
  onTakeAnother,
}: {
  sheet: CountedSheet;
  onDone: () => void;
  onTakeAnother: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const number =
    sheet.ballotNumber === null
      ? ''
      : formatBallotSheetNumber(sheet.ballotNumber);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('ballotCountedTitle')}</DialogTitle>
      </DialogHeader>
      <div
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
      >
        <LuCircleCheck className="size-12 text-success" aria-hidden />
        <p>
          {sheet.categoryName
            ? t.rich('ballotCountedWithCategory', {
                number,
                category: sheet.categoryName,
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })
            : t('ballotCounted', { number })}
        </p>
      </div>
      <DialogFooter className="gap-3">
        <Button variant="outline" onClick={onDone}>
          {tShared('Done')}
        </Button>
        <Button onClick={onTakeAnother}>{t('takeAnotherPhotoAction')}</Button>
      </DialogFooter>
    </>
  );
};
