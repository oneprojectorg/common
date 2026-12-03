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
import type { RefObject } from 'react';

import { useTranslations } from '@/lib/i18n';

export function ConfirmPhaseFormChangeDialog({
  open,
  onOpenChange,
  onConfirm,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** A pointer click need not focus the button that opened the dialog, so name it. */
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent finalFocus={returnFocusRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('confirmFormChangeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('confirmFormChangeDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tShared('Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {t('confirmFormChangeAction')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
