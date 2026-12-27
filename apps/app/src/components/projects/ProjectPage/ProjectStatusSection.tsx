'use client';

import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Header3 } from '@op/sense/Header';
import { toast } from '@op/sense/Toast';
import { useState } from 'react';
import { LuClock, LuTriangleAlert } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { UpdateCadencePicker } from '../UpdateCadence/UpdateCadencePicker';
import {
  type UpdateCadenceState,
  getUpdateCadenceInput,
  getUpdateCadenceState,
} from '../UpdateCadence/updateCadence';
import { trackUpdateCadencePickerOpened } from '../UpdateCadence/updateCadenceAnalytics';
import { useUpdateCadenceText } from '../UpdateCadence/useUpdateCadenceText';
import { useProjectDates } from '../projectDates';
import { ProjectSideAction } from './ProjectSideSection';
import { ProjectStatusCard } from './ProjectStatusCard';
import type { ProjectEditProps } from './projectEdit';
import { useEditActionFocus } from './useEditActionFocus';

/**
 * The Status section: the status card, when the next update is due, and, for
 * a person who may set it, the update cadence in its edit mode. Each cadence
 * change saves at once; Done only closes the edit mode.
 */
export const ProjectStatusSection = ({
  project,
  isEditing,
  canStartEditing,
  onEditingChange,
}: {
  project: ProjectWithAccess;
} & ProjectEditProps) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();
  const canSetCadence = project.access.setUpdateCadence;
  const isEditingCadence = isEditing && canSetCadence;
  const { editActionRef, closeEditing } = useEditActionFocus({
    isEditing,
    onEditingChange,
  });
  const setUpdateCadence = useSetUpdateCadence(project);
  let action = null;
  if (isEditingCadence) {
    action = (
      <ProjectSideAction
        icon={<LuClock aria-hidden />}
        label={tRoot('Done')}
        isPending={setUpdateCadence.isPending}
        onClick={closeEditing}
      />
    );
  } else if (canSetCadence && canStartEditing) {
    action = (
      <ProjectSideAction
        ref={editActionRef}
        icon={<LuClock aria-hidden />}
        label={t('setCadenceAction')}
        onClick={() => {
          onEditingChange(true);
          trackUpdateCadencePickerOpened({
            surface: 'project_page',
            processInstanceId: project.processInstanceId ?? undefined,
            projectId: project.id,
          });
        }}
      />
    );
  }

  return (
    <ProjectStatusCard
      phases={project.phases}
      status={project.status}
      phase={project.phase}
      phaseUpdatedAt={project.phaseUpdatedAt}
      phaseReachedDates={project.phaseReachedDates}
      onHold={project.onHold}
      statusUpdatedAt={project.statusUpdatedAt}
      archive={project.archive}
      statusReason={project.statusReason}
      createdAt={project.createdAt ?? undefined}
      action={action}
    >
      <ProjectUpdateDue project={project} />
      {isEditingCadence ? (
        <ProjectCadenceEditor
          project={project}
          onChange={(value) =>
            setUpdateCadence.mutate({
              projectId: project.id,
              updateCadence: getUpdateCadenceInput(value),
            })
          }
          onClose={closeEditing}
          isSaving={setUpdateCadence.isPending}
        />
      ) : null}
    </ProjectStatusCard>
  );
};

/**
 * When the next update is due, or that it is overdue. A person who may post
 * sees "No set cadence", and, when the organization that ran the process set
 * the cadence, who set it.
 */
const ProjectUpdateDue = ({ project }: { project: ProjectWithAccess }) => {
  const t = useTranslations('projects.page');
  const tCadence = useTranslations('projects.cadence');
  const { formatDay } = useProjectDates();
  const getCadenceText = useUpdateCadenceText();
  const canPost = project.updateAuthorProfileIds.length > 0;
  const organizationName = project.process?.organizationName;
  let dueLine = null;

  if (project.nextUpdateDueOn) {
    const date = formatDay(project.nextUpdateDueOn);
    dueLine = (
      <p className="flex items-center gap-2 text-base text-muted-foreground">
        {project.isUpdateOverdue ? (
          <LuTriangleAlert aria-hidden className="size-4 shrink-0" />
        ) : (
          <LuClock aria-hidden className="size-4 shrink-0" />
        )}
        {project.isUpdateOverdue
          ? tCadence('updateOverdue', { date })
          : tCadence('nextUpdateDue', { date })}
      </p>
    );
  } else if (canPost && project.updateCadence === null) {
    dueLine = (
      <p className="flex items-center gap-2 text-base text-muted-foreground">
        <LuClock aria-hidden className="size-4 shrink-0" />
        {t('noSetCadence')}
      </p>
    );
  }

  return (
    <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
      {dueLine}
      {canPost && !project.access.setUpdateCadence && organizationName ? (
        <p className="text-base text-muted-foreground">
          {t.rich('cadenceSetByProcess', {
            cadence: getCadenceText(project.updateCadence),
            organization: organizationName,
            bdi: (chunks) => <bdi>{chunks}</bdi>,
          })}
        </p>
      ) : null}
    </div>
  );
};

const ProjectCadenceEditor = ({
  project,
  onChange,
  onClose,
  isSaving,
}: {
  project: ProjectWithAccess;
  onChange: (value: UpdateCadenceState) => void;
  onClose: () => void;
  isSaving: boolean;
}) => {
  const t = useTranslations('projects.page');
  const [value, setValue] = useState(() =>
    getUpdateCadenceState(project.updateCadence),
  );
  const baseDay = (
    project.lastUpdatedAt ??
    project.createdAt ??
    new Date().toISOString()
  ).slice(0, 10);

  return (
    <div
      className="flex flex-col gap-3 border-t pt-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isSaving) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <Header3 className="font-sans text-base font-strong">
        {t('cadenceEditHeading')}
      </Header3>
      <UpdateCadencePicker
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
        baseDay={baseDay}
        isFirstUpdate={false}
        idPrefix={`project-${project.id}`}
      />
    </div>
  );
};

/**
 * Saves the update cadence. On success the page shows the new due date at
 * once; the realtime channel then refreshes `projects.get`.
 */
const useSetUpdateCadence = (project: ProjectWithAccess) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();

  return trpc.projects.setUpdateCadence.useMutation({
    onSuccess: (updated) => {
      utils.projects.get.setData({ slug: project.slug }, (current) =>
        current ? { ...current, ...updated } : current,
      );
    },
    onError: (error) => {
      logger.error('Update cadence save failed', {
        error,
        projectId: project.id,
      });
      toast.error(t('saveError'));
    },
  });
};
