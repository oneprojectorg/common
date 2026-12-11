'use client';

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

/** Shown after a save that left the phase without dates: leave now, or stay and pick them. */
export function PhaseDatesMissingDialog({
  open,
  onFinishLater,
  onAddDates,
}: {
  open: boolean;
  /** Leaves for the process overview, as a save with dates does. */
  onFinishLater: () => void;
  /** Closes the dialog and opens the phase's date picker; the dates picked there save at once. */
  onAddDates: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');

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
            {t('phaseDatesMissingSaved')}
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
