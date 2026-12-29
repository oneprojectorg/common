'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ExternalBallotScanDetail } from '@op/common/client';
import { Alert, AlertDescription } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import { Field, FieldLabel } from '@op/sense/Field';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@op/sense/Sheet';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { type ReactNode, Suspense, useId, useState } from 'react';
import { LuCircleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';

import { ReadingFields } from './ReadingFields';
import { ScanPhoto } from './ScanPhoto';
import { ScanStatusAlert } from './ScanStatusAlert';
import {
  ASIDE_REASONS,
  ASIDE_REASON_MESSAGE_KEYS,
  type ExternalBallotAsideReason,
  isScanReading,
} from './externalBallotScanCopy';
import { useTrackReviewOpened } from './paperBallotAnalytics';
import { useSheetHeading } from './scanLabels';
import { useScanReview } from './useScanReview';

/**
 * One sheet of an upload, beside the list: its photo, what is wrong with it,
 * the fields to correct, and the ways to set it aside.
 */
export const ScanSidePanel = ({
  processInstanceId,
  scanId,
  onClose,
}: {
  processInstanceId: string;
  /** Null closes the panel. */
  scanId: string | null;
  onClose: () => void;
}) => {
  const t = useTranslations('paperBallot');

  return (
    <Sheet
      open={scanId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent side="inline-end" className="w-full sm:max-w-xl">
        {scanId ? (
          <APIErrorBoundary
            fallbacks={{
              default: () => (
                <PanelFallback title={t('addPaperBallotsTitle')}>
                  <ErrorMessage />
                </PanelFallback>
              ),
            }}
          >
            <Suspense
              fallback={
                <PanelFallback title={t('addPaperBallotsTitle')}>
                  <Skeleton className="h-96 w-full" />
                </PanelFallback>
              }
            >
              <ScanPanelSuspense
                processInstanceId={processInstanceId}
                scanId={scanId}
                onClose={onClose}
              />
            </Suspense>
          </APIErrorBoundary>
        ) : null}
      </SheetContent>
    </Sheet>
  );
};

const PanelFallback = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <>
    <SheetHeader>
      <SheetTitle>{title}</SheetTitle>
    </SheetHeader>
    <div className="px-6">{children}</div>
  </>
);

const ScanPanelSuspense = ({
  processInstanceId,
  scanId,
  onClose,
}: {
  processInstanceId: string;
  scanId: string;
  onClose: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const [scan] = trpc.decision.getExternalBallotScan.useSuspenseQuery({
    scanId,
  });
  const [options] = trpc.decision.getExternalBallotOptions.useSuspenseQuery({
    processInstanceId,
  });
  const isRead = !isScanReading(scan.status);

  useTrackReviewOpened({ processInstanceId, scan: isRead ? scan : null });

  if (!isRead) {
    return (
      <PanelFallback title={t('addPaperBallotsTitle')}>
        <div className="flex flex-col gap-4">
          <p aria-live="polite" className="text-muted-foreground">
            {t('readingBallot')}
          </p>
          <Skeleton className="h-96 w-full" />
        </div>
      </PanelFallback>
    );
  }

  return (
    <ScanPanelReview
      // The fields start again from each scan, and once it is read.
      key={scan.id}
      processInstanceId={processInstanceId}
      scan={scan}
      categories={options.categories}
      onClose={onClose}
    />
  );
};

const ScanPanelReview = ({
  processInstanceId,
  scan,
  categories,
  onClose,
}: {
  processInstanceId: string;
  scan: ExternalBallotScanDetail;
  categories: { id: string; name: string }[];
  onClose: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const reasonId = useId();
  const heading = useSheetHeading(scan.ballotNumber);
  const review = useScanReview({
    processInstanceId,
    scan,
    hasCategories: categories.length > 0,
  });
  const [asideReason, setAsideReason] =
    useState<ExternalBallotAsideReason | null>(null);
  const isSetAside = scan.status === 'not_counted' || scan.status === 'removed';
  const isEditable = !isSetAside && scan.status !== 'counted';

  const saveChanges = async () => {
    if (!(await review.saveChanges())) {
      toast.error(tShared('Something went wrong'));
    }
  };

  return (
    <>
      <SheetHeader>
        <SheetTitle className="tabular-nums">{heading}</SheetTitle>
        {scan.categoryName ? (
          <SheetDescription>
            <bdi>{scan.categoryName}</bdi>
          </SheetDescription>
        ) : null}
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
        <ScanPhoto
          src={scan.imageUrl}
          ballotNumber={scan.ballotNumber}
          className="mx-auto max-w-xs"
        />
        <ScanStatusAlert
          scan={scan}
          problems={isEditable ? review.problems : []}
        />
        <div role="status" className="contents">
          {review.hasWriteFailed ? (
            <Alert variant="destructive" role="note">
              <LuCircleAlert aria-hidden />
              <AlertDescription>
                {tShared('Something went wrong')}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
        {isEditable ? (
          <ReadingFields
            scan={scan}
            categories={categories}
            draft={review.draft}
            problems={review.problems}
            onChange={review.setDraft}
          />
        ) : null}
        {asideReason !== null ? (
          <Field className="gap-1.5">
            <FieldLabel htmlFor={reasonId}>{t('asideReasonLabel')}</FieldLabel>
            <NativeSelect
              id={reasonId}
              className="w-full"
              value={asideReason}
              onChange={(event) => {
                const reason = ASIDE_REASONS.find(
                  (option) => option === event.target.value,
                );
                if (reason) {
                  setAsideReason(reason);
                }
              }}
            >
              {ASIDE_REASONS.map((reason) => (
                <NativeSelectOption key={reason} value={reason}>
                  {t(ASIDE_REASON_MESSAGE_KEYS[reason])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </div>
      <SheetFooter className="flex-row flex-wrap justify-end gap-3 px-6 py-4">
        {isSetAside ? (
          <Button
            variant="outline"
            className="me-auto"
            disabled={review.isPending}
            onClick={review.restore}
          >
            {t('countAfterAllAction')}
          </Button>
        ) : null}
        {scan.status === 'duplicate' ? (
          <Button
            variant="outline"
            className="me-auto"
            disabled={review.isPending}
            onClick={review.remove}
          >
            {t('removeFromUploadAction')}
          </Button>
        ) : null}
        {isEditable && scan.status !== 'duplicate' && asideReason === null ? (
          <Button
            variant="outline"
            className="me-auto"
            disabled={review.isPending}
            onClick={() => setAsideReason('blank')}
          >
            {t('dontCountAction')}
          </Button>
        ) : null}
        {asideReason !== null ? (
          <>
            <Button variant="outline" onClick={() => setAsideReason(null)}>
              {tShared('Cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={review.isPending}
              onClick={() => {
                review.setAside(asideReason);
                setAsideReason(null);
              }}
            >
              {t('dontCountAction')}
            </Button>
          </>
        ) : null}
        {isEditable && review.isChanged && asideReason === null ? (
          <Button
            variant="outline"
            disabled={review.problems.length > 0 || review.isPending}
            onClick={() => void saveChanges()}
          >
            {tShared('Save changes')}
          </Button>
        ) : null}
        {asideReason === null ? (
          <Button onClick={onClose}>{tShared('Done')}</Button>
        ) : null}
      </SheetFooter>
    </>
  );
};
