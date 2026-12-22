import { trpc } from '@op/api/client';
import {
  DROPPED_PROJECT_STATUS,
  ON_HOLD_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostUpdate } from '@/components/PostUpdate';

import { useProjectStatusLabel } from '../../projectStatus';
import {
  type ProjectSteward,
  ProjectStewardAvatar,
} from '../ProjectStewardLink';
import { ProjectUpdateAuthorSelect } from '../ProjectUpdateAuthorSelect';
import { useProjectUpdateAuthor } from '../useProjectUpdateAuthor';
import { ProjectUpdateStatusSelect } from './ProjectUpdateStatusSelect';

const PROJECT_UPDATE_CHARACTER_LIMIT = 480;

/** The select option that keeps the current status. */
const STAY_OPTION = 'stay';
/** The select options that start and end a hold. Never a phase id. */
const HOLD_ON_OPTION = 'hold:on';
const HOLD_OFF_OPTION = 'hold:off';
/** The select option that drops the project. Never a phase id. */
const DROP_OPTION = 'drop';

/**
 * The composer at the top of the Updates column, for the people who manage
 * the project. An update is posted as a steward organization; when the person
 * may post as several, a select chooses which. When the person picks another
 * phase, or to put the project on hold, resume it or drop it, the update is
 * posted first, then the status is set with the new post's id.
 */
export const ProjectUpdateComposer = ({
  projectId,
  profileId,
  status,
  phase,
  onHold,
  phases,
  authors,
}: {
  projectId: string;
  profileId: string;
  /** The project's current status: its phase, or `dropped`. */
  status: ProjectStatus;
  /** The phase the project is in, or was in when it was dropped. */
  phase: ProjectStatus;
  /** Whether the project is on hold in its phase. */
  onHold: boolean;
  /** The phases the project moves through, in order. */
  phases: ProjectPhaseStatus[];
  /** The steward organizations the person may post as. The last one chosen, or the first, is chosen at the start. */
  authors: [ProjectSteward, ...ProjectSteward[]];
}) => {
  const t = useTranslations('projects');
  const tRoot = useTranslations();
  const [selectedOption, setSelectedOption] = useState(STAY_OPTION);
  const { author = authors[0], setAuthorProfileId } = useProjectUpdateAuthor({
    projectId,
    authors,
  });
  const getStatusLabel = useProjectStatusLabel();

  const utils = trpc.useUtils();
  const getChangeDescription = (result: {
    status: ProjectStatus;
    onHold: boolean;
  }): string => {
    if (result.onHold) {
      return t('updates.postedOnHoldDescription');
    }

    if (result.status.kind === 'dropped') {
      return t('updates.postedDroppedDescription');
    }

    return onHold && result.status.id === status.id
      ? t('updates.postedResumedDescription')
      : t('updates.postedMovedDescription', {
          phase: getStatusLabel(result.status),
        });
  };

  // The status is set after the post, so the composer can be gone by then.
  // The callbacks sit on the hook, which runs them even after an unmount.
  const setStatus = trpc.projects.setStatus.useMutation({
    onSuccess: (result) => {
      void utils.projects.get.invalidate();
      void utils.projects.listStatusUpdates.invalidate({ projectId });
      void utils.projects.listHistory.invalidate({ projectId });
      toast.success(t('updates.postedTitle'), {
        description: getChangeDescription(result),
      });
    },
    onError: (error, change) => {
      logger.error('Project status change failed', { error, projectId });
      toast.error(t('updates.statusError'), {
        action: {
          label: tRoot('Try again'),
          onClick: () => setStatus.mutate(change),
        },
      });
    },
  });

  const isDropped = status.kind === 'dropped';
  const holdOption = onHold
    ? { id: HOLD_OFF_OPTION, label: t('updates.statusResumeOption') }
    : { id: HOLD_ON_OPTION, label: t('updates.statusHoldOption') };
  // A dropped project takes no hold and no second drop: it can only move.
  const statusOptions = [
    {
      id: STAY_OPTION,
      label: isDropped
        ? t('updates.statusKeepDroppedOption')
        : t('updates.statusStayOption', { phase: getStatusLabel(status) }),
    },
    ...getMovePhases({ phases, phase, isDropped }).map((movePhase) => ({
      id: movePhase.id,
      label: t('updates.statusMoveOption', {
        phase: getStatusLabel(movePhase),
      }),
    })),
    ...(isDropped
      ? []
      : [
          holdOption,
          { id: DROP_OPTION, label: t('updates.statusDropOption') },
        ]),
  ];

  const getSelectedStatus = (): string | null => {
    if (selectedOption === HOLD_ON_OPTION) {
      return ON_HOLD_PROJECT_STATUS;
    }

    if (selectedOption === HOLD_OFF_OPTION) {
      return status.id;
    }

    if (selectedOption === DROP_OPTION) {
      return DROPPED_PROJECT_STATUS;
    }

    return phases.some(({ id }) => id === selectedOption)
      ? selectedOption
      : null;
  };

  const handlePostSuccess = (createdPost?: { id: string }) => {
    const selectedStatus = getSelectedStatus();
    setSelectedOption(STAY_OPTION);
    // The page reads the project on the server, so its realtime channels
    // are not live until the client reads it again.
    void utils.projects.get.invalidate();

    if (selectedStatus === null) {
      toast.success(t('updates.postedTitle'), {
        description: t('updates.postedDescription'),
      });
      return;
    }

    setStatus.mutate({
      projectId,
      status: selectedStatus,
      postId: createdPost?.id,
    });
  };

  return (
    <PostUpdate
      profileId={profileId}
      className="gap-4 p-4 shadow-2xs has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-0"
      classNames={{
        field: 'ps-0',
        mediaButton: 'ms-0 px-3 hover:bg-accent',
        toolbar: 'border-transparent',
        counter: 'tabular-nums',
      }}
      buttonSize="sm"
      authorProfileId={author.id}
      avatar={<ProjectStewardAvatar steward={author} size="default" />}
      avatarTitle={t('updates.composerAvatarTitle', { name: author.name })}
      characterLimit={PROJECT_UPDATE_CHARACTER_LIMIT}
      maxLength={PROJECT_UPDATE_CHARACTER_LIMIT}
      placeholder={t('updates.composerPlaceholder')}
      fieldLabel={t('updates.composerLabel')}
      label={t('updates.postAction')}
      emptyPostError={t('updates.emptyPostError')}
      createErrorMessage={t('updates.postError')}
      onSuccess={handlePostSuccess}
      toolbarActions={
        <div className="me-auto flex flex-wrap items-center gap-2">
          {authors.length > 1 ? (
            <ProjectUpdateAuthorSelect
              label={t('updates.authorLabel')}
              authors={authors}
              value={author.id}
              onChange={setAuthorProfileId}
            />
          ) : null}
          <ProjectUpdateStatusSelect
            className="shrink-0"
            label={t('updates.statusLabel')}
            options={statusOptions}
            value={selectedOption}
            onChange={setSelectedOption}
          />
        </div>
      }
    />
  );
};

/**
 * The phases the composer offers a move to: the later phases in order, then
 * the earlier ones. A dropped project can also take up the phase it was
 * dropped in, first.
 */
const getMovePhases = ({
  phases,
  phase,
  isDropped,
}: {
  phases: ProjectPhaseStatus[];
  phase: ProjectStatus;
  isDropped: boolean;
}): ProjectPhaseStatus[] => {
  const index = phases.findIndex(({ id }) => id === phase.id);

  if (index === -1) {
    return phases;
  }

  return [
    ...(isDropped ? phases.slice(index, index + 1) : []),
    ...phases.slice(index + 1),
    ...phases.slice(0, index),
  ];
};
