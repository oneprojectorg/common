'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type {
  CreatedExternalBallotBatch,
  ExternalBallotBatchSummary,
} from '@op/api/encoders';
import { APP_NAME } from '@op/core';
import { logger } from '@op/logging/client';
import { Alert, AlertDescription, AlertTitle } from '@op/sense/Alert';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { LuChevronLeft, LuChevronRight, LuCircleAlert } from 'react-icons/lu';

import {
  type Locale,
  getLocaleDirection,
  i18nConfig,
  useTranslations,
} from '@/lib/i18n';

import { ErrorMessage } from '@/components/ErrorMessage';
import { localeDisplayNames } from '@/components/LocaleChooser';

import { BallotSheet } from './BallotSheet';
import { BallotSheetLocaleProvider } from './BallotSheetLocaleProvider';
import { BallotSheets } from './BallotSheets';
import { getPrintableCategories } from './ballotPrintOptions';
import { BALLOT_SHEET_PAGE } from './ballotSheetGeometry';
import { formatBallotSheetNumber } from './ballotSheetNumber';

interface PrintBallotsDialogProps {
  processInstanceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the batch after the browser's print dialog returns. */
  onPrinted: (batch: ExternalBallotBatchSummary) => void;
}

type PrintStep = 'setup' | 'preview';

interface PrintedBatch {
  created: CreatedExternalBallotBatch;
  locale: Locale;
}

const DEFAULT_SHEET_COUNT = '50';

/**
 * Sets up one print of paper ballots, previews it, records it as a batch and
 * opens the browser's print dialog. The sheets stay mounted after the dialog
 * closes, so the browser can print them again; unmount this to drop them.
 */
export const PrintBallotsDialog = ({
  processInstanceId,
  open,
  onOpenChange,
  onPrinted,
}: PrintBallotsDialogProps) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const [step, setStep] = useState<PrintStep>('setup');
  const [isCreating, setIsCreating] = useState(false);
  const [printedBatch, setPrintedBatch] = useState<PrintedBatch | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const isPrinting = isCreating || printedBatch !== null;

  // A batch that exists has used its sheet numbers, so the dialog stays open
  // until the browser's print dialog returns.
  const handleOpenChange = (isOpen: boolean) => {
    if (isOpen || !isPrinting) {
      onOpenChange(isOpen);
    }
  };

  const handleSheetsReady = ({ batch }: CreatedExternalBallotBatch) => {
    window.print();
    onOpenChange(false);
    toast.success(
      t('sentToPrintSuccess', {
        count: batch.lastBallotNumber - batch.firstBallotNumber + 1,
        first: formatBallotSheetNumber(batch.firstBallotNumber),
        last: formatBallotSheetNumber(batch.lastBallotNumber),
      }),
    );
    onPrinted(batch);
  };

  // The batch exists, but its sheets cannot print. The dialog lets go, so the
  // admin can print a new batch.
  const handleSheetsError = (error: unknown) => {
    logger.error('Could not render the paper ballot sheets', { error });
    toast.error(tShared('Something went wrong'));
    setPrintedBatch(null);
    setIsCreating(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          ref={popupRef}
          // The dialog takes focus, not its first field.
          initialFocus={popupRef}
          className={cn(
            // transition-none: the dialog sets a duration, which would animate
            // the width between the steps.
            'transition-none sm:max-w-dialog sm:overflow-hidden',
            step === 'setup' ? 'sm:w-140' : 'sm:w-180',
          )}
        >
          <APIErrorBoundary
            fallbacks={{
              default: () => (
                <PrintBallotsDialogFallback>
                  <ErrorMessage />
                </PrintBallotsDialogFallback>
              ),
            }}
          >
            <Suspense
              fallback={
                <PrintBallotsDialogFallback>
                  <Skeleton className="h-64 w-full" />
                </PrintBallotsDialogFallback>
              }
            >
              <PrintBallotsStepsSuspense
                processInstanceId={processInstanceId}
                step={step}
                onStepChange={setStep}
                isPrinting={isPrinting}
                onCreatingChange={setIsCreating}
                onCreated={setPrintedBatch}
                onCancel={() => handleOpenChange(false)}
              />
            </Suspense>
          </APIErrorBoundary>
        </DialogContent>
      </Dialog>
      {printedBatch ? (
        <BallotSheets
          key={printedBatch.created.batch.id}
          content={printedBatch.created.snapshot}
          firstSheetNumber={printedBatch.created.batch.firstBallotNumber}
          count={
            printedBatch.created.batch.lastBallotNumber -
            printedBatch.created.batch.firstBallotNumber +
            1
          }
          logoUrl={printedBatch.created.logoUrl}
          decisionUrl={printedBatch.created.decisionUrl}
          locale={printedBatch.locale}
          onReady={() => handleSheetsReady(printedBatch.created)}
          onError={handleSheetsError}
        />
      ) : null}
    </>
  );
};

const PrintBallotsDialogFallback = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('paperBallot');

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('printSetupTitle')}</DialogTitle>
      </DialogHeader>
      <div className="p-6">{children}</div>
    </>
  );
};

const PrintBallotsStepsSuspense = ({
  processInstanceId,
  step,
  onStepChange,
  isPrinting,
  onCreatingChange,
  onCreated,
  onCancel,
}: {
  processInstanceId: string;
  step: PrintStep;
  onStepChange: (step: PrintStep) => void;
  /** A batch is being created, or exists and its sheets are loading for the printer. */
  isPrinting: boolean;
  onCreatingChange: (isCreating: boolean) => void;
  onCreated: (printedBatch: PrintedBatch) => void;
  onCancel: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const pageLocale = useLocale();
  const [options] = trpc.decision.getExternalBallotOptions.useSuspenseQuery({
    processInstanceId,
  });
  // Undefined is the ballot of the whole decision.
  const [categoryId, setCategoryId] = useState(() =>
    options.isCategoryRequired
      ? getPrintableCategories(options)[0]?.id
      : undefined,
  );
  const [locale, setLocale] = useState<Locale>(
    () => getLocale(pageLocale) ?? i18nConfig.defaultLocale,
  );
  const [quantity, setQuantity] = useState(DEFAULT_SHEET_COUNT);
  const [hasRejectedQuantity, setHasRejectedQuantity] = useState(false);
  const quantityRef = useRef<HTMLInputElement>(null);
  const categoryFieldId = useId();
  const localeFieldId = useId();
  const quantityFieldId = useId();
  const quantityHelpId = useId();

  const createBatch = trpc.decision.createExternalBallotBatch.useMutation({
    onSuccess: (created, input) => onCreated({ created, locale: input.locale }),
    onError: (error) => {
      onCreatingChange(false);
      logger.error('Could not create the paper ballot batch', { error });
      toast.error(tShared('Something went wrong'));
    },
  });

  const sheetCount = getSheetCount({
    quantity,
    max: options.maxBallotCount,
  });
  const isQuantityInvalid = hasRejectedQuantity && sheetCount === null;
  const category = options.categories.find(({ id }) => id === categoryId);

  const showPreview = () => {
    if (sheetCount === null) {
      setHasRejectedQuantity(true);
      quantityRef.current?.focus();
      return;
    }

    onStepChange('preview');
  };

  if (step === 'preview' && sheetCount !== null) {
    return (
      <PrintBallotsPreview
        processInstanceId={processInstanceId}
        categoryId={categoryId}
        categoryName={category?.name ?? null}
        locale={locale}
        sheetCount={sheetCount}
        firstSheetNumber={options.nextBallotNumber}
        logoUrl={options.logoUrl}
        decisionUrl={options.decisionUrl}
        isPrinting={isPrinting}
        onBack={() => onStepChange('setup')}
        onPrint={() => {
          onCreatingChange(true);
          createBatch.mutate({
            processInstanceId,
            taxonomyTermId: categoryId,
            locale,
            count: sheetCount,
          });
        }}
      />
    );
  }

  let quantityHelp = t('sheetCountLimitHint', { max: options.maxBallotCount });
  if (isQuantityInvalid) {
    quantityHelp = t('sheetCountError', { max: options.maxBallotCount });
  } else if (sheetCount !== null) {
    quantityHelp = t('sheetRange', {
      count: sheetCount,
      first: formatBallotSheetNumber(options.nextBallotNumber),
      last: formatBallotSheetNumber(options.nextBallotNumber + sheetCount - 1),
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('printSetupTitle')}</DialogTitle>
        <DialogDescription>
          {t('printSetupDescription', { appName: APP_NAME })}
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
        <div className="grid grid-cols-2 gap-3">
          {options.categories.length > 0 ? (
            <Field className="min-w-0 gap-1.5">
              <FieldLabel htmlFor={categoryFieldId}>
                {t('categoryLabel')}
              </FieldLabel>
              <NativeSelect
                id={categoryFieldId}
                className="w-full"
                value={categoryId ?? ''}
                onChange={(event) =>
                  setCategoryId(event.target.value || undefined)
                }
              >
                {options.isCategoryRequired ? null : (
                  <NativeSelectOption value="">
                    {t('allCategoriesOption')}
                  </NativeSelectOption>
                )}
                {options.categories.map(({ id, name, proposalCount }) => (
                  <NativeSelectOption
                    key={id}
                    value={id}
                    disabled={proposalCount === 0}
                  >
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
          <Field className="min-w-0 gap-1.5">
            <FieldLabel htmlFor={localeFieldId}>
              {t('languageLabel')}
            </FieldLabel>
            <NativeSelect
              id={localeFieldId}
              className="w-full"
              value={locale}
              onChange={(event) => {
                const selected = getLocale(event.target.value);
                if (selected) {
                  setLocale(selected);
                }
              }}
            >
              {i18nConfig.locales.map((supportedLocale) => (
                <NativeSelectOption
                  key={supportedLocale}
                  value={supportedLocale}
                  lang={supportedLocale}
                >
                  {localeDisplayNames[supportedLocale]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <Field className="gap-1.5">
          <FieldLabel htmlFor={quantityFieldId}>
            {t('sheetCountLabel')}
          </FieldLabel>
          <Input
            ref={quantityRef}
            id={quantityFieldId}
            className="max-w-40 tracking-wider tabular-nums"
            inputMode="numeric"
            maxLength={String(options.maxBallotCount).length}
            autoComplete="off"
            dir="ltr"
            value={quantity}
            aria-invalid={isQuantityInvalid || undefined}
            aria-describedby={quantityHelpId}
            onChange={(event) => setQuantity(event.target.value.trim())}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                showPreview();
              }
            }}
          />
          <FieldDescription
            id={quantityHelpId}
            aria-live="polite"
            className={cn(
              'tabular-nums',
              isQuantityInvalid && 'text-destructive',
            )}
          >
            {quantityHelp}
          </FieldDescription>
        </Field>
        <Alert variant="info" role="note" className="gap-y-1">
          <LuCircleAlert aria-hidden />
          <AlertTitle>{t('printFromHereTitle')}</AlertTitle>
          <AlertDescription>
            {t('printFromHereDescription', { appName: APP_NAME })}
          </AlertDescription>
        </Alert>
      </div>
      <DialogFooter className="gap-3">
        <Button variant="outline" onClick={onCancel}>
          {tShared('Cancel')}
        </Button>
        <Button onClick={showPreview}>{t('previewAction')}</Button>
      </DialogFooter>
    </>
  );
};

const PrintBallotsPreview = ({
  processInstanceId,
  categoryId,
  categoryName,
  locale,
  sheetCount,
  firstSheetNumber,
  logoUrl,
  decisionUrl,
  isPrinting,
  onBack,
  onPrint,
}: {
  processInstanceId: string;
  categoryId: string | undefined;
  categoryName: string | null;
  locale: Locale;
  sheetCount: number;
  firstSheetNumber: number;
  logoUrl: string | null;
  decisionUrl: string;
  isPrinting: boolean;
  onBack: () => void;
  onPrint: () => void;
}) => {
  const t = useTranslations('paperBallot');
  const tShared = useTranslations();
  const [sheetIndex, setSheetIndex] = useState(0);
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const lastSheetIndex = sheetCount - 1;
  const sheetNumber = firstSheetNumber + sheetIndex;
  const summary = {
    language: localeDisplayNames[locale],
    count: sheetCount,
    first: formatBallotSheetNumber(firstSheetNumber),
    last: formatBallotSheetNumber(firstSheetNumber + lastSheetIndex),
  };

  // A disabled button drops focus, so it moves to the other arrow.
  const showSheet = (index: number) => {
    setSheetIndex(index);

    if (index === 0) {
      nextRef.current?.focus();
    } else if (index === lastSheetIndex) {
      previousRef.current?.focus();
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {t('printSheetsAction', { count: sheetCount })}
        </DialogTitle>
        <DialogDescription>
          {categoryName === null
            ? t('previewSummary', summary)
            : t.rich('previewSummaryWithCategory', {
                ...summary,
                category: categoryName,
                bdi: isolate,
              })}
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center gap-6 overflow-auto bg-muted p-6 max-sm:gap-2 max-sm:px-2 max-sm:py-4">
        <Button
          ref={previousRef}
          variant="outline"
          size="icon"
          className="max-sm:size-9"
          aria-label={t('previousBallotLabel')}
          disabled={sheetIndex === 0}
          onClick={() => showSheet(sheetIndex - 1)}
        >
          <LuChevronLeft className="rtl:-scale-x-100" aria-hidden />
        </Button>
        <BallotSheetPreviewFrame
          label={
            categoryName === null
              ? t('previewSheetLabel', {
                  number: formatBallotSheetNumber(sheetNumber),
                })
              : t('previewSheetLabelWithCategory', {
                  category: categoryName,
                  number: formatBallotSheetNumber(sheetNumber),
                })
          }
        >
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
              fallback={<Skeleton className="size-full rounded-none" />}
            >
              <BallotSheetPreviewSuspense
                processInstanceId={processInstanceId}
                categoryId={categoryId}
                locale={locale}
                sheetNumber={sheetNumber}
                logoUrl={logoUrl}
                decisionUrl={decisionUrl}
              />
            </Suspense>
          </APIErrorBoundary>
        </BallotSheetPreviewFrame>
        <Button
          ref={nextRef}
          variant="outline"
          size="icon"
          className="max-sm:size-9"
          aria-label={t('nextBallotLabel')}
          disabled={sheetIndex >= lastSheetIndex}
          onClick={() => showSheet(sheetIndex + 1)}
        >
          <LuChevronRight className="rtl:-scale-x-100" aria-hidden />
        </Button>
      </div>
      <div className="flex shrink-0 items-center justify-center gap-4 border-t px-6 py-3">
        <p
          aria-live="polite"
          className="min-w-0 text-center text-sm text-muted-foreground tabular-nums"
        >
          {t('previewPagingStatus', {
            current: sheetIndex + 1,
            count: sheetCount,
            number: formatBallotSheetNumber(sheetNumber),
          })}
        </p>
      </div>
      <DialogFooter className="gap-3">
        <Button variant="outline" disabled={isPrinting} onClick={onBack}>
          {tShared('Back')}
        </Button>
        <Button loading={isPrinting} onClick={onPrint}>
          {t('printSheetsAction', { count: sheetCount })}
        </Button>
      </DialogFooter>
    </>
  );
};

/** A box as wide as the dialog allows that scales the sheet inside it to fit. */
const BallotSheetPreviewFrame = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);

  useEffect(() => {
    if (frame === null) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setFrameWidth(entry.contentRect.width);
      }
    });
    observer.observe(frame);

    return () => observer.disconnect();
  }, [frame]);

  return (
    <div
      ref={setFrame}
      role="img"
      aria-label={label}
      // The scaled page is anchored to the left edge in both page directions.
      dir="ltr"
      className="min-w-0 shrink grow-0 basis-110 overflow-hidden border bg-background"
      style={PREVIEW_FRAME_STYLE}
    >
      <div
        style={{
          ...PREVIEW_PAGE_STYLE,
          transform: `scale(${frameWidth / BALLOT_SHEET_PAGE.width})`,
        }}
      >
        {children}
      </div>
    </div>
  );
};

const BallotSheetPreviewSuspense = ({
  processInstanceId,
  categoryId,
  locale,
  sheetNumber,
  logoUrl,
  decisionUrl,
}: {
  processInstanceId: string;
  categoryId: string | undefined;
  locale: Locale;
  sheetNumber: number;
  logoUrl: string | null;
  decisionUrl: string;
}) => {
  const [content] = trpc.decision.getExternalBallotPreview.useSuspenseQuery({
    processInstanceId,
    taxonomyTermId: categoryId,
  });

  return (
    <BallotSheetLocaleProvider locale={locale}>
      <div lang={locale} dir={getLocaleDirection(locale)}>
        <BallotSheet
          content={content}
          sheetNumber={sheetNumber}
          logoUrl={logoUrl}
          decisionUrl={decisionUrl}
        />
      </div>
    </BallotSheetLocaleProvider>
  );
};

const PREVIEW_FRAME_STYLE: CSSProperties = {
  aspectRatio: `${BALLOT_SHEET_PAGE.width} / ${BALLOT_SHEET_PAGE.height}`,
};

const PREVIEW_PAGE_STYLE: CSSProperties = {
  width: BALLOT_SHEET_PAGE.width,
  height: BALLOT_SHEET_PAGE.height,
  transformOrigin: 'top left',
};

const isolate = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

const WHOLE_NUMBER = /^\d+$/;

/** The number of sheets the field holds, or null when it is not one a batch takes. */
const getSheetCount = ({
  quantity,
  max,
}: {
  quantity: string;
  max: number;
}): number | null => {
  const count = Number(quantity);

  return WHOLE_NUMBER.test(quantity) && count >= 1 && count <= max
    ? count
    : null;
};

const getLocale = (value: string): Locale | undefined =>
  i18nConfig.locales.find((supportedLocale) => supportedLocale === value);
