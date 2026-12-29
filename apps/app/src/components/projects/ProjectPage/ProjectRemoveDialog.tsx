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
import type { RefObject } from 'react';

import { useRouter, useTranslations } from '@/lib/i18n';

import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';
import { PROJECTS_PATH } from '@/components/projects/paths';

import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';

/** Confirms the removal, then opens the projects list. */
export const ProjectRemoveDialog = ({
  project,
  isOpen,
  onOpenChange,
  onRemoved,
  finalFocus,
}: {
  project: ProjectWithAccess;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Called after the delete, before the page goes away. */
  onRemoved: () => void;
  /** Where focus goes when the dialog closes, for example the menu trigger. */
  finalFocus?: RefObject<HTMLButtonElement | null>;
}) => {
  const t = useTranslations('projects.edit');
  const tRoot = useTranslations();
  const router = useRouter();
  const utils = trpc.useUtils();

  const remove = trpc.projects.delete.useMutation({
    onSuccess: () => {
      toast(t('removedTitle'), {
        description: t.rich('removedDescription', {
          name: project.name,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        }),
      });
      router.push(PROJECTS_PATH);
      // Back would restore the removed page, with its dehydrated project,
      // from the router's back/forward cache. A refresh drops that cache.
      router.refresh();
      onRemoved();
    },
    onError: (error) => {
      // 409: an update was posted after the menu offered Remove.
      if (getHttpStatus(error) === 409) {
        toast.error(t('removeHasUpdatesError'));
        void utils.posts.listProfilePosts.invalidate({
          profileId: project.profileId,
        });
        return;
      }
      logger.error('Project remove failed', { error, projectId: project.id });
      toast.error(t('removeError'));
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
      <AlertDialogContent
        finalFocus={finalFocus}
        className="data-[size=default]:sm:max-w-140"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('removeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('removeDescription')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost">
            {tRoot('Cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            aria-busy={remove.isPending || undefined}
            onClick={() => {
              if (!remove.isPending) {
                remove.mutate({ projectId: project.id });
              }
            }}
          >
            <PendingIcon isPending={remove.isPending}>{null}</PendingIcon>
            {t('removeAction')}
          </AlertDialogAction>
          <PendingStatus
            isPending={remove.isPending}
            label={t('removingStatus')}
          />
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
