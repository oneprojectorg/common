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
import { type ReactNode, useId } from 'react';
import { LuArrowDownToLine } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DialogCloseButton } from '@/components/DialogCloseButton';

import {
  ExportProposalsRunAction,
  ExportTruncationNotice,
} from './ExportProposalsRunAction';
import {
  type ExportProposalsRunInput,
  type ExportProposalsRunState,
  isExportRunInProgress,
} from './useExportProposalsRun';

interface ExportProposalsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: ExportProposalsRunState;
  /** What the primary action starts while the run is idle. */
  input: ExportProposalsRunInput;
  /** Translated line under the title that says what the file holds. */
  description: string;
  /** Proposals in this phase, shown on the "All proposals" option. Omit while unknown; the option then shows no count. */
  proposalCount?: number;
  /** The controls that choose what the file includes. */
  children: ReactNode;
}

/**
 * The export trigger and the dialog where an admin chooses what a proposals
 * export includes. The caller holds `run`, so the run survives a close.
 */
export const ExportProposalsDialog = ({
  open,
  onOpenChange,
  run,
  input,
  description,
  proposalCount,
  children,
}: ExportProposalsDialogProps) => {
  const t = useTranslations();
  const isInProgress = isExportRunInProgress(run);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <LuArrowDownToLine aria-hidden />
        {t('Export')}
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="gap-5 p-6 sm:max-w-140 sm:shadow-lg"
      >
        <DialogHeader className="gap-1 border-b-0 p-0 pe-9">
          <DialogTitle>
            {t('decisions.proposals.exportDialogTitle')}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogCloseButton />
        <ExportScopeField
          proposalCount={proposalCount}
          disabled={isInProgress}
        />
        <ExportFormatField disabled={isInProgress} />
        {children}
        {run.status === 'completed' && run.truncation ? (
          <ExportTruncationNotice
            rowCount={run.truncation.rowCount}
            total={run.truncation.total}
          />
        ) : null}
        <DialogFooter className="border-t-0 bg-popover p-0">
          <DialogClose render={<Button variant="ghost" />}>
            {t('Cancel')}
          </DialogClose>
          <ExportProposalsRunAction
            run={run}
            input={input}
            label={t('Export')}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

/** Which proposals the file holds. One option until the export takes a selection. */
const ExportScopeField = ({
  proposalCount,
  disabled,
}: {
  proposalCount?: number;
  disabled: boolean;
}) => {
  const t = useTranslations();
  const id = useId();
  const legendId = `${id}-legend`;
  const allOptionId = `${id}-all`;

  return (
    <FieldSet className="gap-0">
      <FieldLegend id={legendId} variant="label" className="text-sm">
        {t('decisions.proposals.exportScopeLabel')}
      </FieldLegend>
      <RadioGroup
        aria-labelledby={legendId}
        defaultValue="all"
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
      </RadioGroup>
    </FieldSet>
  );
};

/** The file format. One option until the export writes another. */
const ExportFormatField = ({ disabled }: { disabled: boolean }) => {
  const t = useTranslations();
  const id = useId();
  const triggerId = `${id}-format`;
  const hintId = `${id}-format-hint`;
  const formatItems = [
    { value: 'csv', label: t('decisions.proposals.exportCsvFormatOption') },
  ];

  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={triggerId} className="text-sm">
        {t('decisions.proposals.exportFormatLabel')}
      </FieldLabel>
      <Select items={formatItems} defaultValue="csv" disabled={disabled}>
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
        {t('decisions.proposals.exportFormatHint')}
      </FieldDescription>
    </Field>
  );
};
