'use client';

import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@op/sense/Field';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useId } from 'react';
import { LuArrowDownToLine } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DialogCloseButton } from '@/components/DialogCloseButton';

import { ExportTruncationNotice } from './ExportProposalsRunAction';
import type { ProposalExportFormat } from './proposalExportFormat';
import type {
  ProposalExportScope,
  ProposalExportScopeChoice,
} from './proposals/proposalExportScope';
import {
  type ExportProposalsRunState,
  isExportRunInProgress,
} from './useExportProposalsRun';

interface ExportProposalsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerLabel: string;
  isTriggerDisabled?: boolean;
  /** Below `sm` the trigger shows its icon alone; the label stays its accessible name. */
  isTriggerCompact?: boolean;
  size?: ExportProposalsDialogSize;
  children: ReactNode;
}

type ExportProposalsDialogSize = 'default' | 'wide';

interface ExportProposalsOptionsStepProps {
  run: ExportProposalsRunState;
  /** Translated line under the title that says what the file holds. */
  description: string;
  /** Proposals in this phase. Omit while unknown for no count. */
  proposalCount?: number;
  proposalScope: ProposalExportScope;
  onProposalScopeChoiceChange: (choice: ProposalExportScopeChoice) => void;
  /** Absent: CSV. */
  format?: ProposalExportFormat;
  /** Omit to offer CSV only. */
  onFormatChange?: (format: ProposalExportFormat) => void;
  /** Shown above the footer. Omit for none. */
  notice?: ReactNode;
  /** The footer's primary control: the run's action, or a step forward. */
  primaryAction: ReactNode;
  children: ReactNode;
}

const DIALOG_SIZE_CLASS_NAMES: Record<ExportProposalsDialogSize, string> = {
  default: 'sm:max-w-140',
  wide: 'sm:max-w-180',
};

export const ExportProposalsDialog = ({
  open,
  onOpenChange,
  triggerLabel,
  isTriggerDisabled = false,
  isTriggerCompact = false,
  size = 'default',
  children,
}: ExportProposalsDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogTrigger
      render={
        <Button
          variant="outline"
          className={cn(isTriggerCompact && 'max-sm:size-11 max-sm:px-0')}
        />
      }
      disabled={isTriggerDisabled}
    >
      <LuArrowDownToLine aria-hidden />
      <span className={cn(isTriggerCompact && 'max-sm:sr-only')}>
        {triggerLabel}
      </span>
    </DialogTrigger>
    <DialogContent
      showCloseButton={false}
      className={cn('gap-5 p-6 sm:shadow-lg', DIALOG_SIZE_CLASS_NAMES[size])}
    >
      {children}
      <DialogCloseButton />
    </DialogContent>
  </Dialog>
);

export const ExportProposalsOptionsStep = ({
  run,
  description,
  proposalCount,
  proposalScope,
  onProposalScopeChoiceChange,
  format,
  onFormatChange,
  notice,
  primaryAction,
  children,
}: ExportProposalsOptionsStepProps) => {
  const t = useTranslations();
  const isInProgress = isExportRunInProgress(run);

  return (
    <>
      <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
        <DialogTitle
          ref={focusIfFocusWasLost}
          tabIndex={-1}
          className="outline-none"
        >
          {t('decisions.proposals.exportDialogTitle')}
        </DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <ExportScopeField
        proposalCount={proposalCount}
        proposalScope={proposalScope}
        onChoiceChange={onProposalScopeChoiceChange}
        disabled={isInProgress}
      />
      <ExportFormatField
        format={format}
        onFormatChange={onFormatChange}
        disabled={isInProgress}
      />
      {children}
      {notice}
      <ExportRunTruncationNotice run={run} />
      <DialogFooter className="border-t-0 bg-popover p-0">
        <DialogClose render={<Button variant="ghost" />}>
          {t('Cancel')}
        </DialogClose>
        {primaryAction}
      </DialogFooter>
    </>
  );
};

export const ExportProposalsStepSkeleton = () => {
  const t = useTranslations();

  return (
    <>
      <ExportProposalsDialogHeader
        title={t('decisions.proposals.exportDialogTitle')}
      />
      <div aria-hidden className="flex flex-col gap-5">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </>
  );
};

export const ExportProposalsStepError = () => {
  const t = useTranslations();

  return (
    <>
      <ExportProposalsDialogHeader
        title={t('decisions.proposals.exportDialogTitle')}
        description={t('Something went wrong')}
      />
      <DialogFooter className="border-t-0 bg-popover p-0">
        <DialogClose render={<Button variant="ghost" />}>
          {t('Cancel')}
        </DialogClose>
      </DialogFooter>
    </>
  );
};

const ExportProposalsDialogHeader = ({
  title,
  description,
}: {
  title: string;
  description?: string;
}) => (
  <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
    <DialogTitle>{title}</DialogTitle>
    {description ? <DialogDescription>{description}</DialogDescription> : null}
  </DialogHeader>
);

export const ExportRunTruncationNotice = ({
  run,
}: {
  run: ExportProposalsRunState;
}) =>
  run.status === 'completed' && run.truncation ? (
    <ExportTruncationNotice
      rowCount={run.truncation.rowCount}
      total={run.truncation.total}
    />
  ) : null;

/** Focuses a step's title only when the control that changed the step left the page with it. */
export function focusIfFocusWasLost(node: HTMLElement | null) {
  if (
    node &&
    (document.activeElement === null ||
      document.activeElement === document.body)
  ) {
    node.focus();
  }
}

const ExportScopeField = ({
  proposalCount,
  proposalScope,
  onChoiceChange,
  disabled,
}: {
  proposalCount?: number;
  proposalScope: ProposalExportScope;
  onChoiceChange: (choice: ProposalExportScopeChoice) => void;
  disabled: boolean;
}) => {
  const t = useTranslations();
  const id = useId();
  const legendId = `${id}-legend`;
  const allOptionId = `${id}-all`;
  const selectedOptionId = `${id}-selected`;
  const pickedCount = proposalScope.pickedIds.size;

  return (
    <FieldSet className="gap-0">
      <FieldLegend id={legendId} variant="label" className="text-sm">
        {t('decisions.proposals.exportScopeLabel')}
      </FieldLegend>
      <RadioGroup
        aria-labelledby={legendId}
        value={proposalScope.choice}
        onValueChange={(next) => {
          if (next === 'all' || next === 'selected') {
            onChoiceChange(next);
          }
        }}
        disabled={disabled}
        className="gap-2.5"
      >
        <OptionBox
          htmlFor={allOptionId}
          control={<RadioGroupItem id={allOptionId} value="all" />}
          label={t('decisions.proposals.exportAllProposalsOption')}
          description={
            proposalCount == null
              ? undefined
              : t('decisions.proposals.exportPhaseProposalsCount', {
                  count: proposalCount,
                })
          }
        />
        <OptionBox
          htmlFor={selectedOptionId}
          control={<RadioGroupItem id={selectedOptionId} value="selected" />}
          label={t('decisions.proposals.exportSelectedProposalsOption')}
          description={
            pickedCount > 0
              ? t('decisions.proposals.exportPickedProposalsCount', {
                  count: pickedCount,
                })
              : t('decisions.proposals.exportSelectedProposalsHint')
          }
        />
      </RadioGroup>
    </FieldSet>
  );
};

const ExportFormatField = ({
  format = 'csv',
  onFormatChange,
  disabled,
}: {
  format?: ProposalExportFormat;
  onFormatChange?: (format: ProposalExportFormat) => void;
  disabled: boolean;
}) => {
  const t = useTranslations();
  const id = useId();
  const triggerId = `${id}-format`;
  const hintId = `${id}-format-hint`;
  const formatItems: { value: ProposalExportFormat; label: string }[] = [
    { value: 'csv', label: t('decisions.proposals.exportCsvFormatOption') },
  ];
  if (onFormatChange) {
    formatItems.push({
      value: 'pdf',
      label: t('decisions.proposals.exportPdfFormatOption'),
    });
  }

  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={triggerId} className="text-sm">
        {t('decisions.proposals.exportFormatLabel')}
      </FieldLabel>
      <Select
        items={formatItems}
        value={format}
        onValueChange={(next) => {
          if (next === 'csv' || next === 'pdf') {
            onFormatChange?.(next);
          }
        }}
        disabled={disabled}
      >
        <SelectTrigger
          id={triggerId}
          aria-describedby={hintId}
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {formatItems.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription id={hintId}>
        {format === 'pdf'
          ? t('decisions.proposals.exportPdfFormatHint')
          : t('decisions.proposals.exportFormatHint')}
      </FieldDescription>
    </Field>
  );
};
