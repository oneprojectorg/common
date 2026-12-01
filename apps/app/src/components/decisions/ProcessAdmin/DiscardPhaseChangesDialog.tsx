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

import { useRouter, useTranslations } from '@/lib/i18n';

export function DiscardPhaseChangesDialog({
  open,
  onOpenChange,
  leaveHref,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaveHref: string;
  onDiscard?: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const router = useRouter();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('discardPhaseChangesTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('discardPhaseChangesDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tShared('Keep editing')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onDiscard?.();
              router.push(leaveHref);
            }}
          >
            {tShared('Discard')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
