'use client';

import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  NotificationPanel,
  NotificationPanelActions,
  NotificationPanelHeader,
  NotificationPanelItem,
  NotificationPanelList,
} from '@op/sense/NotificationPanel';
import { ProfileItem } from '@op/sense/ProfileItem';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { ProjectStewardAvatar } from './ProjectStewardLink';

/**
 * The asks to co-steward the project that the viewer may answer, one row per
 * organization, with Decline and Accept. Renders nothing when there is none.
 */
export const ProjectStewardshipAsks = ({
  project,
}: {
  project: ProjectWithAccess;
}) => {
  const t = useTranslations('projects.stewardshipAsks');
  const tStewards = useTranslations('projects.stewards');
  const tRoot = useTranslations();
  const { acceptStewardships, removeStewards } =
    useStewardshipAnswerMutations(project);
  const asks = project.stewards.filter(({ id }) =>
    project.answerableStewardProfileIds.includes(id),
  );
  const isAnswering = acceptStewardships.isPending || removeStewards.isPending;

  if (asks.length === 0) {
    return null;
  }

  return (
    <NotificationPanel>
      <NotificationPanelHeader title={t('heading')} count={asks.length} />
      <NotificationPanelList>
        {asks.map((ask) => {
          const variables = {
            projectId: project.id,
            stewardProfileIds: [ask.id],
          };
          const isAccepting =
            acceptStewardships.isPending &&
            acceptStewardships.variables?.stewardProfileIds[0] === ask.id;
          const isDeclining =
            removeStewards.isPending &&
            removeStewards.variables?.stewardProfileIds[0] === ask.id;

          return (
            <NotificationPanelItem key={ask.id}>
              <ProfileItem
                avatar={<ProjectStewardAvatar steward={ask} size="lg" />}
                title={ask.name}
                description={t('description')}
              />
              <NotificationPanelActions>
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  loading={isDeclining}
                  disabled={isAnswering}
                  onClick={() =>
                    removeStewards.mutate(variables, {
                      onSuccess: () => {
                        toast.success(t('declinedToast', { name: ask.name }));
                      },
                    })
                  }
                >
                  {tRoot('Decline')}
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  loading={isAccepting}
                  disabled={isAnswering}
                  onClick={() =>
                    acceptStewardships.mutate(variables, {
                      onSuccess: () => {
                        toast.success(
                          tStewards('addedStatus', { name: ask.name }),
                        );
                      },
                    })
                  }
                >
                  {tRoot('Accept')}
                </Button>
              </NotificationPanelActions>
            </NotificationPanelItem>
          );
        })}
      </NotificationPanelList>
    </NotificationPanel>
  );
};

/**
 * Accept and decline. On success the page refetches the project and its
 * history, so the stewards, `access` and History change without a reload.
 */
const useStewardshipAnswerMutations = (project: ProjectWithAccess) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();

  const handlers = {
    onSuccess: () => {
      void utils.projects.get.invalidate({ slug: project.slug });
      void utils.projects.listHistory.invalidate({ projectId: project.id });
    },
    onError: (error: unknown) => {
      logger.error('Answering a project steward ask failed', {
        error,
        projectId: project.id,
      });
      toast.error(t('saveError'));
    },
  };

  return {
    acceptStewardships: trpc.projects.acceptStewardships.useMutation(handlers),
    removeStewards: trpc.projects.removeStewards.useMutation(handlers),
  };
};
