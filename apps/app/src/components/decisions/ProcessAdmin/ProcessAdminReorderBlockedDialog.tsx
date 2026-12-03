'use client';

import type { PhaseReorderBlock } from '@op/common/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

export function ReorderBlockedDialog({
  block,
  nameOf,
  onDismiss,
}: {
  block: PhaseReorderBlock | null;
  nameOf: (id: string) => string;
  onDismiss: () => void;
}) {
  const t = useTranslations('decisions.processAdmin.phaseReorder');
  const getCopy = (block: PhaseReorderBlock) => {
    const name = nameOf(block.phaseId);
    switch (block.reason) {
      case 'currentPhase':
      case 'pastPhase':
        return {
          title: t.rich('blockedStartedTitle', { name, phase: bdi }),
          body: t('blockedStartedBody'),
        };
      case 'beforeCurrentPhase': {
        const current = nameOf(block.currentPhaseId);
        return {
          title: t.rich('blockedBeforeCurrentTitle', {
            name,
            current,
            phase: bdi,
            currentPhase: bdi,
          }),
          body: t.rich('blockedBeforeCurrentBody', {
            current,
            currentPhase: bdi,
          }),
        };
      }
      case 'currentPhaseMissing':
        return {
          title: t('blockedMissingTitle'),
          body: t('blockedMissingBody'),
        };
      case 'resultsPhase':
      case 'afterResultsPhase': {
        const results = nameOf(
          block.reason === 'resultsPhase'
            ? block.phaseId
            : block.resultsPhaseId,
        );
        return {
          title: t.rich('blockedResultsTitle', { results, phase: bdi }),
          body: t('blockedResultsBody'),
        };
      }
    }
  };
  const copy = block ? getCopy(block) : null;

  return (
    <AlertDialog
      open={block !== null}
      onOpenChange={(open) => {
        if (!open) {
          onDismiss();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={onDismiss}>
            {t('acknowledge')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
