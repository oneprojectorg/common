'use client';

import { trpc } from '@op/api/client';
import type { ProcessInstance } from '@op/api/encoders';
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
import { useState } from 'react';
import { LuEllipsis } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { DuplicateProcessModal } from '../DuplicateProcessModal';
import { getProcessAdminStatus } from './processAdminStatus';

interface ProcessAdminActionsMenuProps {
  name: string;
  instance: Pick<
    ProcessInstance,
    'id' | 'name' | 'steward' | 'status' | 'access'
  >;
}

type OpenDialog = 'duplicate' | 'delete' | null;

/**
 * Duplicate for any process, Delete for a draft only: a launched process holds
 * what people did in it, so it is never deleted from here.
 */
export function ProcessAdminActionsMenu({
  name,
  instance,
}: ProcessAdminActionsMenuProps) {
  const t = useTranslations();
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);

  if (!instance.access?.admin) {
    return null;
  }

  const isDraft = getProcessAdminStatus(instance.status) === 'draft';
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

      {/* Mounted on demand: a menu item cannot be a DialogTrigger, and each dialog owns its mutation. */}
      {openDialog === 'duplicate' ? (
        <DuplicateProcessModal
          item={{ name, processInstance: instance }}
          onClose={close}
          getDestination={(slug) => `/decisions/${slug}/manage`}
        />
      ) : null}
      {openDialog === 'delete' ? (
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
      router.replace('/decisions?tab=drafts');
    },
    onError: () => {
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
            disabled={isLocked}
          >
            {isLocked
              ? t('decisions.deletingProgress')
              : t('decisions.deleteDraftAction')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
