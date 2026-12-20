import { trpc } from '@op/api/client';
import {
  ON_HOLD_PROJECT_STATUS,
  type ProjectPhaseStatus,
  type ProjectStatus,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { PostUpdate } from '@/components/PostUpdate';

import { useProjectStatusLabel } from '../../projectStatus';
import {
  type ProjectSteward,
  ProjectStewardAvatar,
} from '../ProjectStewardLink';
import { ProjectUpdateStatusSelect } from './ProjectUpdateStatusSelect';

const PROJECT_UPDATE_CHARACTER_LIMIT = 480;

/** The select option that keeps the current status. */
const STAY_OPTION = 'stay';
/** The select options that start and end a hold. Never a phase id. */
const HOLD_ON_OPTION = 'hold:on';
const HOLD_OFF_OPTION = 'hold:off';

/**
 * The composer at the top of the Updates column, for the people who manage
 * the project. An update is posted as a steward organization; when the person
 * may post as several, a select chooses which. When the person picks another
 * phase, or to put the project on hold or resume it, the update is posted
 * first, then the status is set with the new post's id.
 */
export const ProjectUpdateComposer = ({
  projectId,
  profileId,
  status,
  onHold,
  phases,
  authors,
}: {
  projectId: string;
  profileId: string;
  /** The project's current status. */
  status: ProjectStatus;
  /** Whether the project is on hold in its phase. */
  onHold: boolean;
  /** The phases the project moves through, in order. */
  phases: ProjectPhaseStatus[];
  /** The steward organizations the person may post as. The first is chosen at the start. */
  authors: [ProjectSteward, ...ProjectSteward[]];
}) => {
  const t = useTranslations('projects');
  const tRoot = useTranslations();
  const [selectedOption, setSelectedOption] = useState(STAY_OPTION);
  const [selectedAuthorId, setSelectedAuthorId] = useState(authors[0].id);
  const author =
    authors.find(({ id }) => id === selectedAuthorId) ?? authors[0];
  const getStatusLabel = useProjectStatusLabel();

  const utils = trpc.useUtils();
  const setStatus = trpc.projects.setStatus.useMutation();

  const changeStatus = (change: { status: string; postId?: string }): void =>
    setStatus.mutate(
      { projectId, ...change },
      {
        onSuccess: (result) => {
          void utils.projects.get.invalidate();
          void utils.projects.listStatusUpdates.invalidate({ projectId });
          void utils.projects.listHistory.invalidate({ projectId });
          toast.success(t('updates.postedTitle'), {
            description: getChangeDescription(result),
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

  const otherPhases = getOtherPhases({ status, phases });
  const toMoveOption = ({ phase }: { phase: ProjectPhaseStatus }) => ({
    id: phase.id,
    label: t('updates.statusMoveOption', { phase: getStatusLabel(phase) }),
  });
  const statusOptions = [
    {
      id: STAY_OPTION,
      label: t('updates.statusStayOption', { phase: getStatusLabel(status) }),
    },
    ...otherPhases.filter(({ isDrop }) => !isDrop).map(toMoveOption),
    onHold
      ? { id: HOLD_OFF_OPTION, label: t('updates.statusResumeOption') }
      : { id: HOLD_ON_OPTION, label: t('updates.statusHoldOption') },
    ...otherPhases
      .filter(({ isDrop }) => isDrop)
      .map(({ phase }) => ({
        id: phase.id,
        label: t('updates.statusDropOption'),
      })),
  ];

  const getChangeDescription = (result: {
    status: ProjectStatus;
    onHold: boolean;
  }): string => {
    if (result.onHold) {
      return t('updates.postedOnHoldDescription');
    }

    return onHold && result.status.id === status.id
      ? t('updates.postedResumedDescription')
      : t('updates.postedMovedDescription', {
          phase: getStatusLabel(result.status),
        });
  };

  const getSelectedStatus = (): string | null => {
    if (selectedOption === HOLD_ON_OPTION) {
      return ON_HOLD_PROJECT_STATUS;
    }

    if (selectedOption === HOLD_OFF_OPTION) {
      return status.id;
    }

    return phases.some(({ id }) => id === selectedOption)
      ? selectedOption
      : null;
  };

  const handlePostSuccess = (createdPost?: { id: string }) => {
    const selectedStatus = getSelectedStatus();
    setSelectedOption(STAY_OPTION);

    if (selectedStatus === null) {
      toast.success(t('updates.postedTitle'), {
        description: t('updates.postedDescription'),
      });
      return;
    }

    changeStatus({ status: selectedStatus, postId: createdPost?.id });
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
              onChange={setSelectedAuthorId}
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

/** The select of the steward organizations the person may post as. */
const ProjectUpdateAuthorSelect = ({
  label,
  authors,
  value,
  onChange,
}: {
  label: string;
  authors: ProjectSteward[];
  /** The profile id of the chosen organization. */
  value: string;
  onChange: (authorProfileId: string) => void;
}) => (
  <NativeSelect
    size="sm"
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className="shrink-0"
  >
    {authors.map(({ id, name }) => (
      <NativeSelectOption key={id} value={id} dir="auto">
        {name}
      </NativeSelectOption>
    ))}
  </NativeSelect>
);

/**
 * The phases the composer offers besides the current one: the later phases
 * in order, then the earlier ones, then dropping the project, which moves it
 * to the first dropped phase. Other dropped phases come before the drop.
 */
const getOtherPhases = ({
  status,
  phases,
}: {
  status: ProjectStatus;
  phases: ProjectPhaseStatus[];
}): Array<{ phase: ProjectPhaseStatus; isDrop: boolean }> => {
  const trackPhases = phases.filter(({ kind }) => kind !== 'dropped');
  const index = trackPhases.findIndex(({ id }) => id === status.id);
  const laterPhases = index === -1 ? [] : trackPhases.slice(index + 1);
  const earlierPhases =
    index === -1 ? trackPhases : trackPhases.slice(0, index);
  const [dropPhase, ...otherDroppedPhases] = phases.filter(
    ({ kind, id }) => kind === 'dropped' && id !== status.id,
  );

  return [
    ...[...laterPhases, ...earlierPhases, ...otherDroppedPhases].map(
      (phase) => ({ phase, isDrop: false }),
    ),
    ...(dropPhase && status.kind !== 'dropped'
      ? [{ phase: dropPhase, isDrop: true }]
      : []),
  ];
};
