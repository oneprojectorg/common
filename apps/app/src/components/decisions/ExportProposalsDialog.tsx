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
import type { ReactNode } from 'react';
import { LuArrowDownToLine } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { DialogCloseButton } from '@/components/DialogCloseButton';

import {
  ExportProposalsRunAction,
  ExportTruncationNotice,
} from './ExportProposalsRunAction';
import type {
  ExportProposalsRunInput,
  ExportProposalsRunState,
} from './useExportProposalsRun';

interface ExportProposalsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: ExportProposalsRunState;
  /** What the primary action starts while the run is idle. */
  input: ExportProposalsRunInput;
  /** Translated line under the title that says what the file holds. */
  description: string;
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
  children,
}: ExportProposalsDialogProps) => {
  const t = useTranslations();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <LuArrowDownToLine aria-hidden />
        {t('Export')}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>
            {t('decisions.proposals.exportDialogTitle')}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogCloseButton />
        <div className="flex flex-col gap-4 px-6 py-4">
          {children}
          {run.status === 'completed' && run.truncation ? (
            <ExportTruncationNotice
              rowCount={run.truncation.rowCount}
              total={run.truncation.total}
            />
          ) : null}
        </div>
        <DialogFooter>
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
