'use client';

import { isolateBidi } from '@/utils/isolateBidi';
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
import { useFormatter } from 'next-intl';
import { useId, useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import type { PhaseDeleteBlock } from './adminPhaseKind';
import { useDeletePhase } from './useDeletePhase';

const BLOCK_MESSAGE_KEY = {
  results: 'deletePhaseBlockedResults',
  onlyPhase: 'deletePhaseBlockedOnlyPhase',
  started: 'deletePhaseBlockedStarted',
  finished: 'deletePhaseBlockedFinished',
} as const satisfies Record<
  Exclude<PhaseDeleteBlock['reason'], 'developSource'>,
  string
>;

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
  const format = useFormatter();
  const router = useRouter();
  const deletePhase = useDeletePhase({ slug, onDeleted });
  const [isConfirming, setIsConfirming] = useState(false);
  const blockId = useId();
  const getBlockMessage = (blocked: PhaseDeleteBlock) =>
    blocked.reason === 'developSource'
      ? t('deletePhaseBlockedDevelopSource', {
          count: blocked.dependents.length,
          names: format.list(
            blocked.dependents.map((dependent) =>
              isolateBidi(
                dependent.name ||
                  tShared('decisions.processBuilder.untitledPhase'),
              ),
            ),
          ),
        })
      : t(BLOCK_MESSAGE_KEY[blocked.reason]);
  const blockMessage = block ? getBlockMessage(block) : null;
  const cannotDelete = block !== null || disabled;

  const confirm = () =>
    deletePhase.mutate(
      { phaseId: phaseRowId },
      {
        // Unlike the hook's callbacks, these skip a page the admin has already left.
        onSuccess: () => router.replace(`/decisions/${slug}/manage`),
        onSettled: () => setIsConfirming(false),
      },
    );

  return (
    <div className="flex flex-col items-start gap-6">
      <Separator />
      <div className="flex flex-col items-start">
        <Button
          variant="ghost"
          className="text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          disabled={cannotDelete}
          focusableWhenDisabled
          aria-describedby={blockMessage ? blockId : undefined}
          onClick={() => setIsConfirming(true)}
        >
          <LuTrash2 className="size-4" aria-hidden />
          {t('deletePhaseAction')}
        </Button>
        <div aria-live="polite">
          {blockMessage ? (
            <p id={blockId} className="mt-2 text-muted-foreground">
              {blockMessage}
            </p>
          ) : null}
        </div>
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
            <AlertDialogDescription aria-live="polite">
              {blockMessage ?? t('deletePhaseDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePhase.isPending}>
              {tShared('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={cannotDelete}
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
