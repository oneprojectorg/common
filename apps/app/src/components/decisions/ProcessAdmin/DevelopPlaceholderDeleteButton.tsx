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
import { Button } from '@op/sense/Button';
import { useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** Asks to confirm, then removes the develop placeholder from the timeline. */
export function DevelopPlaceholderDeleteButton({
  noun,
  onConfirm,
  isPending,
}: {
  noun: ProcessNoun;
  /** Runs the delete. The caller stays mounted, because this button unmounts when the delete lands. */
  onConfirm: () => void;
  isPending: boolean;
}) {
  const t = useTranslations('decisions');
  const tAdmin = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const [isConfirming, setIsConfirming] = useState(false);
  const phaseName = t('developPlaceholderName', { noun });

  return (
    <>
      <Button
        variant="ghost"
        className="text-destructive sm:me-auto"
        onClick={() => setIsConfirming(true)}
      >
        <LuTrash2 data-icon="inline-start" className="size-4" aria-hidden />
        {tAdmin('deletePhaseAction')}
      </Button>
      <AlertDialog
        open={isConfirming}
        onOpenChange={(open) => {
          if (!isPending) {
            setIsConfirming(open);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tAdmin.rich('deletePhaseTitle', {
                phaseName,
                name: (chunks) => <bdi>{chunks}</bdi>,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {tAdmin('deletePhaseDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>
              {tShared('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              loading={isPending}
              onClick={onConfirm}
            >
              {tAdmin('deletePhaseConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
