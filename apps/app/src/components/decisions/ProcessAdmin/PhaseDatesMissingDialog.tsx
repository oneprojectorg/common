'use client';

import type { ProcessNoun } from '@op/common/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';

import { useTranslations } from '@/lib/i18n';

import type { AdminPhaseKind } from './adminPhaseKind';

/** Shown after a save that left the phase without dates: leave now, or stay and pick them. */
export function PhaseDatesMissingDialog({
  open,
  kind,
  noun,
  onFinishLater,
  onAddDates,
}: {
  open: boolean;
  kind: AdminPhaseKind;
  noun: ProcessNoun;
  /** Leaves for the process overview, as a save with dates does. */
  onFinishLater: () => void;
  /** Closes the dialog and opens the phase's date picker. */
  onAddDates: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const hasSubmissionForm = kind === 'Collect' || kind === 'Develop';

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        // Escape is the same choice as Finish later: the save already went through.
        if (!next) {
          onFinishLater();
        }
      }}
    >
      {/* The date picker takes focus once it opens, so the dialog returns it nowhere. */}
      <AlertDialogContent finalFocus={false}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('phaseDatesMissingTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {hasSubmissionForm
              ? t('phaseDatesMissingFormSaved', { noun })
              : t('phaseDatesMissingSaved')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('phaseDatesFinishLater')}</AlertDialogCancel>
          <AlertDialogAction onClick={onAddDates}>
            {t('phaseDatesAdd')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
