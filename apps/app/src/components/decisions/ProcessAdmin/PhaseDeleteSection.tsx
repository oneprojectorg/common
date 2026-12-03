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
import { Separator } from '@op/sense/Separator';
import { useId, useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import type { PhaseDeleteBlock } from './adminPhaseKind';
import { useDeletePhase } from './useDeletePhase';

const BLOCK_MESSAGE_KEY = {
  results: 'deletePhaseBlockedResults',
  onlyPhase: 'deletePhaseBlockedOnlyPhase',
  started: 'deletePhaseBlockedStarted',
} as const satisfies Record<PhaseDeleteBlock, string>;

export function PhaseDeleteSection({
  slug,
  phaseRowId,
  phaseName,
  block,
  disabled,
  onDeleted,
}: {
  slug: string;
  phaseRowId: string;
  phaseName: string;
  block: PhaseDeleteBlock | null;
  disabled: boolean;
  onDeleted: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const router = useRouter();
  const deletePhase = useDeletePhase(slug);
  const [isConfirming, setIsConfirming] = useState(false);
  const blockId = useId();

  const confirm = () =>
    deletePhase.mutate(
      { phaseId: phaseRowId },
      {
        onSuccess: () => {
          onDeleted();
          setIsConfirming(false);
          router.replace(`/decisions/${slug}/manage`);
        },
        onError: () => setIsConfirming(false),
      },
    );

  return (
    <div className="flex flex-col items-start gap-6">
      <Separator />
      <div className="flex flex-col items-start gap-2">
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={block !== null || disabled}
          aria-describedby={block ? blockId : undefined}
          onClick={() => setIsConfirming(true)}
        >
          <LuTrash2 className="size-4" aria-hidden />
          {t('deletePhaseAction')}
        </Button>
        {block ? (
          <p id={blockId} className="text-muted-foreground">
            {t(BLOCK_MESSAGE_KEY[block])}
          </p>
        ) : null}
      </div>
      <AlertDialog
        open={isConfirming}
        onOpenChange={(open) => {
          if (!deletePhase.isPending) {
            setIsConfirming(open);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {phaseName
                ? t.rich('deletePhaseTitle', {
                    phaseName,
                    name: (chunks) => <bdi>{chunks}</bdi>,
                  })
                : t('deletePhaseTitleUnnamed')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('deletePhaseDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePhase.isPending}>
              {tShared('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              loading={deletePhase.isPending}
              onClick={confirm}
            >
              {t('deletePhaseConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
