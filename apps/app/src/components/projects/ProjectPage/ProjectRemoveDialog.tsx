import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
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
import { toast } from '@op/sense/Toast';
import { LuTrash2 } from 'react-icons/lu';

import { useRouter, useTranslations } from '@/lib/i18n';

import { PROJECTS_PATH } from '@/components/projects/paths';

import { PendingIcon } from './PendingIcon';

/** Confirms the removal, then opens the projects list. */
export const ProjectRemoveDialog = ({
  project,
  isOpen,
  onOpenChange,
  onRemoved,
}: {
  project: ProjectWithAccess;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Called after the delete, before the page goes away. */
  onRemoved: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const tRoot = useTranslations();
  const router = useRouter();

  const remove = trpc.projects.delete.useMutation({
    onSuccess: () => {
      toast.success(t('removedTitle'), {
        description: t.rich('removedDescription', {
          name: project.name,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        }),
      });
      router.push(PROJECTS_PATH);
      onRemoved();
    },
    onError: (error) => {
      logger.error('Project remove failed', { error, projectId: project.id });
      toast.error(t('removeFailed'));
    },
  });

  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(nextIsOpen) => {
        if (!remove.isPending) {
          onOpenChange(nextIsOpen);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('removeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('removeDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tRoot('Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            aria-busy={remove.isPending || undefined}
            onClick={() => {
              if (!remove.isPending) {
                remove.mutate({ projectId: project.id });
              }
            }}
          >
            <PendingIcon isPending={remove.isPending}>
              <LuTrash2 aria-hidden data-icon="inline-start" />
            </PendingIcon>
            {t('removeAction')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
