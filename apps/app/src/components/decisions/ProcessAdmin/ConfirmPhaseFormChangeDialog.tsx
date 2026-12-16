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

interface FormChanges {
  proposalForm: boolean;
  reviewForm: boolean;
}

export function ConfirmPhaseFormChangeDialog({
  open,
  changes,
  onOpenChange,
  onConfirm,
  returnFocusRef,
}: {
  open: boolean;
  changes: FormChanges;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** A pointer click need not focus the button that opened the dialog, so name it. */
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const copy = getHeadingCopy(changes);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent finalFocus={returnFocusRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(copy.title)}</AlertDialogTitle>
          <AlertDialogDescription
            render={<div />}
            className="flex flex-col gap-2"
          >
            {changes.proposalForm ? (
              <p>{t('confirmFormChangeDescription')}</p>
            ) : null}
            {changes.reviewForm ? (
              <p>{t('confirmReviewFormChangeDescription')}</p>
            ) : null}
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
            {t(copy.action)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function getHeadingCopy({ proposalForm, reviewForm }: FormChanges) {
  if (proposalForm && reviewForm) {
    return {
      title: 'confirmFormsChangeTitle',
      action: 'confirmFormsChangeAction',
    } as const;
  }
  if (reviewForm) {
    return {
      title: 'confirmReviewFormChangeTitle',
      action: 'confirmReviewFormChangeAction',
    } as const;
  }
  return {
    title: 'confirmFormChangeTitle',
    action: 'confirmFormChangeAction',
  } as const;
}
