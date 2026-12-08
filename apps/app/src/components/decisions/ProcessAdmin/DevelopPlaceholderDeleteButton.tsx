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
import { Button } from '@op/sense/Button';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useSaveInstance } from './useSaveInstance';

/** Removes the develop placeholder from the timeline, after a confirmation. */
export function DevelopPlaceholderDeleteButton({
  slug,
  instanceId,
  onDeleted,
}: {
  slug: string;
  instanceId: string;
  onDeleted: () => void;
}) {
  const t = useTranslations('decisions');
  const tAdmin = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const saveInstance = useSaveInstance(slug);
  const [isConfirming, setIsConfirming] = useState(false);
  const phaseName = t('developPlaceholderName');

  const confirm = () =>
    saveInstance.mutate(
      { instanceId, developPlaceholder: null },
      {
        onSuccess: () => {
          toast.success(t('developPlaceholderDeletedSuccess', { phaseName }));
          setIsConfirming(false);
          onDeleted();
        },
      },
    );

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
          if (!saveInstance.isPending) {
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
            <AlertDialogCancel disabled={saveInstance.isPending}>
              {tShared('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              loading={saveInstance.isPending}
              onClick={confirm}
            >
              {tAdmin('deletePhaseConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
