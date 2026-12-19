import { useUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import { type ProjectStatus, isProjectStatus } from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostUpdate } from '@/components/PostUpdate';

import { PROJECT_PHASES, PROJECT_STATUS_LABEL_KEYS } from '../../projectStatus';
import { ProjectUpdateStatusSelect } from './ProjectUpdateStatusSelect';

const PROJECT_UPDATE_CHARACTER_LIMIT = 480;

/** The select option that keeps the current status. */
const STAY_OPTION = 'stay';

/**
 * The composer at the top of the Updates column, for the people who manage
 * the project. When the person picks another phase, the update is posted
 * first, then the status is set with the new post's id.
 */
export const ProjectUpdateComposer = ({
  projectId,
  profileId,
  status,
}: {
  projectId: string;
  profileId: string;
  /** The project's current status. */
  status: ProjectStatus;
}) => {
  const t = useTranslations('projects');
  const tRoot = useTranslations();
  const { user } = useUser();
  const profileName = user?.currentProfile?.name;
  const [selectedOption, setSelectedOption] = useState(STAY_OPTION);
  const getStatusLabel = (value: ProjectStatus) =>
    t(PROJECT_STATUS_LABEL_KEYS[value]);

  const utils = trpc.useUtils();
  const setStatus = trpc.projects.setStatus.useMutation();

  const changeStatus = (change: {
    status: ProjectStatus;
    postId?: string;
  }): void =>
    setStatus.mutate(
      { projectId, ...change },
      {
        onSuccess: (result) => {
          void utils.projects.get.invalidate();
          void utils.projects.listStatusUpdates.invalidate({ projectId });
          void utils.projects.listHistory.invalidate({ projectId });
          toast.success(t('updates.postedTitle'), {
            description: t('updates.postedMovedDescription', {
              phase: getStatusLabel(result.status),
            }),
          });
        },
        onError: (error) => {
          logger.error('Project status change failed', { error, projectId });
          toast.error(t('updates.statusError'), {
            action: {
              label: tRoot('Try again'),
              onClick: () => changeStatus(change),
            },
          });
        },
      },
    );

  const statusOptions = [
    {
      id: STAY_OPTION,
      label: t('updates.statusStayOption', { phase: getStatusLabel(status) }),
    },
    ...getOtherStatuses(status).map((otherStatus) => ({
      id: otherStatus,
      label:
        otherStatus === 'dropped'
          ? t('updates.statusDropOption')
          : t('updates.statusMoveOption', {
              phase: getStatusLabel(otherStatus),
            }),
    })),
  ];

  const handlePostSuccess = (createdPost?: { id: string }) => {
    setSelectedOption(STAY_OPTION);

    if (!isProjectStatus(selectedOption)) {
      toast.success(t('updates.postedTitle'), {
        description: t('updates.postedDescription'),
      });
      return;
    }

    changeStatus({ status: selectedOption, postId: createdPost?.id });
  };

  return (
    <PostUpdate
      profileId={profileId}
      className="gap-4 p-4 shadow-2xs"
      classNames={{
        field: 'ps-0',
        mediaButton: 'ms-0 px-3 hover:bg-accent',
        toolbar: 'border-transparent',
        counter: 'tabular-nums',
      }}
      buttonSize="sm"
      avatarTitle={
        profileName
          ? t('updates.composerAvatarTitle', { name: profileName })
          : undefined
      }
      characterLimit={PROJECT_UPDATE_CHARACTER_LIMIT}
      maxLength={PROJECT_UPDATE_CHARACTER_LIMIT}
      placeholder={t('updates.composerPlaceholder')}
      fieldLabel={t('updates.composerLabel')}
      label={t('updates.postAction')}
      emptyPostError={t('updates.emptyPostError')}
      createErrorMessage={t('updates.postError')}
      onSuccess={handlePostSuccess}
      toolbarActions={
        <ProjectUpdateStatusSelect
          className="me-auto shrink-0"
          label={t('updates.statusLabel')}
          options={statusOptions}
          value={selectedOption}
          onChange={setSelectedOption}
        />
      }
    />
  );
};

/**
 * The statuses the composer offers besides the current one: the later phases
 * in order, then the earlier ones, then dropping the project.
 */
const getOtherStatuses = (status: ProjectStatus): ProjectStatus[] => {
  const index = PROJECT_PHASES.findIndex((phase) => phase === status);
  const laterPhases = index === -1 ? [] : PROJECT_PHASES.slice(index + 1);
  const earlierPhases =
    index === -1 ? PROJECT_PHASES : PROJECT_PHASES.slice(0, index);
  const drop: ProjectStatus[] = status === 'dropped' ? [] : ['dropped'];

  return [...laterPhases, ...earlierPhases, ...drop];
};
