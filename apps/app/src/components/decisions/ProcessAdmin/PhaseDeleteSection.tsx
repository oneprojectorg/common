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
import { useFormatter } from 'next-intl';
import { useRef, useState } from 'react';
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
  const deleteRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const getBlockMessage = (blocked: PhaseDeleteBlock) =>
    blocked.reason === 'developSource'
      ? t.rich('deletePhaseBlockedDevelopSource', {
          count: blocked.dependents.length,
          names: () =>
            format.list(
              blocked.dependents.map((dependent) => (
                <strong key={dependent.id}>
                  <bdi>
                    {dependent.name ||
                      tShared('decisions.processBuilder.untitledPhase')}
                  </bdi>
                </strong>
              )),
            ),
        })
      : t(BLOCK_MESSAGE_KEY[blocked.reason]);

  const confirm = () =>
    deletePhase.mutate(
      { phaseId: phaseRowId },
      {
        // Unlike the hook's callbacks, these skip a page the admin has already left.
        onSuccess: () => router.replace(`/decisions/${slug}/manage`),
        onSettled: () => setIsOpen(false),
      },
    );

  return (
    <div className="flex flex-col items-start gap-6">
      <Separator />
      <Button
        ref={deleteRef}
        variant="ghost"
        className="text-destructive"
        onClick={() => setIsOpen(true)}
      >
        <LuTrash2 className="size-4" aria-hidden />
        {t('deletePhaseAction')}
      </Button>
      <AlertDialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!deletePhase.isPending) {
            setIsOpen(open);
          }
        }}
      >
        <AlertDialogContent finalFocus={deleteRef}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {block
                ? t('deletePhaseBlockedTitle')
                : phaseName
                  ? t.rich('deletePhaseTitle', {
                      phaseName,
                      name: (chunks) => <bdi>{chunks}</bdi>,
                    })
                  : t('deletePhaseTitleUnnamed')}
            </AlertDialogTitle>
            <AlertDialogDescription aria-live="polite">
              {block ? getBlockMessage(block) : t('deletePhaseDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {block ? (
              <AlertDialogCancel>{tShared('Close')}</AlertDialogCancel>
            ) : (
              <>
                <AlertDialogCancel disabled={deletePhase.isPending}>
                  {tShared('Cancel')}
                </AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={disabled}
                  loading={deletePhase.isPending}
                  onClick={confirm}
                >
                  {t('deletePhaseConfirm')}
                </AlertDialogAction>
              </>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
