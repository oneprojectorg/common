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
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { useFormatter } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import type { PhaseDeleteBlock } from './adminPhaseKind';
import { useDeletePhase } from './useDeletePhase';

const BLOCK_MESSAGE_KEY = {
  results: 'deletePhaseBlockedResults',
  onlyPhase: 'deletePhaseBlockedOnlyPhase',
  started: 'deletePhaseBlockedStarted',
  finished: 'deletePhaseBlockedFinished',
  lastCollect: 'deletePhaseBlockedLastCollect',
  firstCollect: 'deletePhaseBlockedFirstCollect',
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
  const router = useRouter();
  const deletePhase = useDeletePhase({ slug, onDeleted });
  const deleteRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const hintId = useId();

  const confirm = () =>
    deletePhase.mutate(
      { phaseId: phaseRowId },
      {
        // Unlike the hook's callbacks, these skip a page the admin has already left.
        onSuccess: () => router.replace(`/decisions/${slug}`),
        onSettled: () => setIsOpen(false),
      },
    );

  // Every process ends with its results phase, so that block is shown on the button, not in a dialog.
  if (block?.reason === 'results') {
    return (
      <div className="flex flex-col items-start gap-6">
        <Separator />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                className="text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                disabled
                focusableWhenDisabled
                aria-describedby={hintId}
              />
            }
          >
            <LuTrash2 className="size-4" aria-hidden />
            {t('deletePhaseAction')}
          </TooltipTrigger>
          <TooltipContent>{t('deletePhaseBlockedResults')}</TooltipContent>
        </Tooltip>
        <span id={hintId} className="sr-only">
          {t('deletePhaseBlockedResults')}
        </span>
      </div>
    );
  }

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
          {block && !deletePhase.isPending ? (
            <BlockedDialogBody block={block} />
          ) : (
            <ConfirmDialogBody
              phaseName={phaseName}
              isSaving={disabled}
              isPending={deletePhase.isPending}
              onConfirm={confirm}
            />
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function BlockedDialogBody({ block }: { block: PhaseDeleteBlock }) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const format = useFormatter();

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{t('deletePhaseBlockedTitle')}</AlertDialogTitle>
        <AlertDialogDescription aria-live="polite">
          {block.reason === 'developSource'
            ? t.rich('deletePhaseBlockedDevelopSource', {
                count: block.dependents.length,
                names: () =>
                  format.list(
                    block.dependents.map((dependent) => (
                      <strong key={dependent.id}>
                        <bdi>
                          {dependent.name ||
                            tShared('decisions.processBuilder.untitledPhase')}
                        </bdi>
                      </strong>
                    )),
                  ),
              })
            : t(BLOCK_MESSAGE_KEY[block.reason])}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{tShared('Close')}</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  );
}

function ConfirmDialogBody({
  phaseName,
  isSaving,
  isPending,
  onConfirm,
}: {
  phaseName: string;
  isSaving: boolean;
  isPending: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();

  return (
    <>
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
          {t('deletePhaseDescription')}
          {isSaving ? (
            <span className="mt-2 block">{t('savingStatus')}</span>
          ) : null}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={isPending}>
          {tShared('Cancel')}
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={isSaving}
          loading={isPending}
          onClick={onConfirm}
        >
          {t('deletePhaseConfirm')}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
