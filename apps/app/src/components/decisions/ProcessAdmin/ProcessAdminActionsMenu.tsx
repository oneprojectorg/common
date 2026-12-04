'use client';

import { trpc } from '@op/api/client';
import { type ProcessInstance, ProcessStatus } from '@op/api/encoders';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import { startTransition, useState } from 'react';
import { LuEllipsis } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { getHttpStatus } from '../DevelopProposals/getHttpStatus';
import { DuplicateProcessModal } from '../DuplicateProcessModal';

interface ProcessAdminActionsMenuProps {
  name: string;
  instance: Pick<
    ProcessInstance,
    'id' | 'name' | 'steward' | 'status' | 'access'
  >;
}

type OpenDialog = 'duplicate' | 'delete' | null;

export function ProcessAdminActionsMenu({
  name,
  instance,
}: ProcessAdminActionsMenuProps) {
  const t = useTranslations();
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);

  if (!instance.access?.admin) {
    return null;
  }

  const isDraft = instance.status === ProcessStatus.DRAFT;
  const close = () => setOpenDialog(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              aria-label={t('decisions.decisionOptionsLabel')}
              variant="ghost"
              size="icon"
            />
          }
        >
          <LuEllipsis className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="bottom" align="end">
          <DropdownMenuItem onClick={() => setOpenDialog('duplicate')}>
            {t('decisions.duplicateAction')}
          </DropdownMenuItem>
          {isDraft ? (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setOpenDialog('delete')}
            >
              {t('decisions.deleteDraftAction')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* A menu item cannot be a DialogTrigger, so the dialogs mount from state. */}
      {openDialog === 'duplicate' ? (
        <DuplicateProcessModal
          item={{ name, processInstance: instance }}
          onClose={close}
          getDestination={(slug) => `/decisions/${slug}/manage`}
        />
      ) : null}
      {openDialog === 'delete' && isDraft ? (
        <DeleteDraftDialog
          name={name}
          instanceId={instance.id}
          onClose={close}
        />
      ) : null}
    </>
  );
}

function DeleteDraftDialog({
  name,
  instanceId,
  onClose,
}: {
  name: string;
  instanceId: string;
  onClose: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const utils = trpc.useUtils();
  const deleteMutation = trpc.decision.deleteDecision.useMutation({
    onSuccess: () => {
      toast.success(t('decisions.deleteDecisionSuccess'));
      utils.decision.listDecisionProfiles.invalidate();
      startTransition(() => router.replace('/decisions?tab=drafts'));
    },
    onError: (error) => {
      if (getHttpStatus(error) === 409) {
        toast.error(t('decisions.processAdmin.deleteDraftRefused'));
        utils.decision.listDecisionProfiles.invalidate();
        onClose();
        // Launching replaced this draft's slug, so the page at the old one is gone.
        startTransition(() => router.replace('/decisions'));
        return;
      }
      toast.error(t('decisions.deleteDecisionError'));
    },
  });
  // Held open after success too, until the page it sits on is gone.
  const isLocked = deleteMutation.isPending || deleteMutation.isSuccess;

  return (
    <AlertDialog open onOpenChange={(open) => !open && !isLocked && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t.rich('decisions.processAdmin.deleteDraftTitle', {
              name,
              bdi: (chunks) => <bdi>{chunks}</bdi>,
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t('decisions.deleteDraftWarning')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isLocked}>
            {t('decisions.keepDraftAction')}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => deleteMutation.mutate({ instanceId })}
            loading={isLocked}
          >
            {t('decisions.deleteDraftAction')}
          </AlertDialogAction>
        </AlertDialogFooter>
        <p role="status" className="sr-only">
          {isLocked ? t('decisions.deletingProgress') : null}
        </p>
      </AlertDialogContent>
    </AlertDialog>
  );
}
