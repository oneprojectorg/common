'use client';

import { trpc } from '@op/api/client';
import type { Project, ProjectWithAccess } from '@op/api/encoders';
import { PROJECT_STEWARDS_MAX_COUNT } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { FieldDescription, FieldLabel } from '@op/sense/Field';
import { toast } from '@op/sense/Toast';
import { useId, useState } from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { StewardOrganizationPicker } from '../StewardOrganizationPicker';
import { useNotBuiltYet } from '../notBuiltYet';
import { PendingIcon } from './PendingIcon';
import {
  ProjectSideAction,
  ProjectSideRowsCard,
  ProjectSideSection,
} from './ProjectSideSection';
import type { ProjectSteward } from './ProjectStewardLink';
import { ProjectStewardRow, ProjectStewardsCard } from './ProjectStewardsCard';
import type { ProjectEditProps } from './projectEdit';
import {
  getProjectStewardGroups,
  getVisiblePendingStewards,
} from './projectPageSections';
import { useEditActionFocus } from './useEditActionFocus';

/**
 * The Stewards section, with its edit mode for a project Admin: remove a
 * steward or an ask, and ask any organization on Common.
 */
export const ProjectStewardsSection = ({
  project,
  isEditing,
  canStartEditing,
  onEditingChange,
}: {
  project: ProjectWithAccess;
} & ProjectEditProps) => {
  const tRoot = useTranslations();
  const canEdit = project.access.admin;
  const { accepted, pending } = getProjectStewardGroups(project.stewards);
  const { editActionRef, closeEditing } = useEditActionFocus({
    isEditing,
    onEditingChange,
  });

  if (isEditing && canEdit) {
    return (
      <ProjectStewardsEditor
        project={project}
        accepted={accepted}
        pending={pending}
        onClose={closeEditing}
      />
    );
  }

  return (
    <ProjectStewardsCard
      stewards={accepted}
      pending={getVisiblePendingStewards({
        pending,
        canEdit,
        answerableStewardProfileIds: project.answerableStewardProfileIds,
      })}
      canEdit={canEdit}
      action={
        canEdit && canStartEditing ? (
          <ProjectSideAction
            ref={editActionRef}
            icon={<LuPencil aria-hidden />}
            label={tRoot('Edit')}
            onClick={() => onEditingChange(true)}
          />
        ) : null
      }
    />
  );
};

/** Each change saves at once. Done only closes the edit mode. */
const ProjectStewardsEditor = ({
  project,
  accepted,
  pending,
  onClose,
}: {
  project: ProjectWithAccess;
  accepted: Array<ProjectSteward>;
  pending: Array<ProjectSteward>;
  onClose: () => void;
}) => {
  const t = useTranslations('projects.stewards');
  const tPage = useTranslations('projects.page');
  const tRoot = useTranslations();
  const showNotBuiltYet = useNotBuiltYet();
  const inputId = useId();
  const hintId = useId();
  const [pickerNode, setPickerNode] = useState<HTMLDivElement | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const { addStewards, removeStewards } = useProjectStewardsMutations(project);
  const isSaving = addStewards.isPending || removeStewards.isPending;
  const removingProfileId = removeStewards.isPending
    ? removeStewards.variables?.stewardProfileIds[0]
    : undefined;
  const linkedProfileIds = project.stewards.map(({ id }) => id);
  const isFull = project.stewards.length >= PROJECT_STEWARDS_MAX_COUNT;

  const handleAdd = ({ id, name }: { id: string; name: string }) => {
    if (isSaving) {
      return;
    }

    addStewards.mutate(
      { projectId: project.id, stewardProfileIds: [id] },
      {
        onSuccess: ({ stewards }) => {
          const added = stewards.find((steward) => steward.id === id);
          setAnnouncement(
            added?.acceptedAt
              ? t('addedStatus', { name })
              : t('askedStatus', { name }),
          );
        },
      },
    );
  };

  const handleRemove = ({ id, name }: ProjectSteward) => {
    if (isSaving) {
      return;
    }

    removeStewards.mutate(
      { projectId: project.id, stewardProfileIds: [id] },
      {
        onSuccess: () => {
          setAnnouncement(t('removedStatus', { name }));
          // The pressed button is gone; the search is the next control.
          document.getElementById(inputId)?.focus();
        },
      },
    );
  };

  const renderRemoveButton = (steward: ProjectSteward) => (
    <Button
      variant="ghost"
      size="sm"
      className="shrink-0 text-muted-foreground"
      aria-label={t('removeLabel', { name: steward.name })}
      aria-busy={removingProfileId === steward.id || undefined}
      onClick={() => handleRemove(steward)}
    >
      <PendingIcon isPending={removingProfileId === steward.id}>
        {null}
      </PendingIcon>
      {tRoot('Remove')}
    </Button>
  );

  return (
    <ProjectSideSection
      title={tPage('stewardsHeading')}
      action={
        <ProjectSideAction
          icon={<LuPencil aria-hidden />}
          label={tRoot('Done')}
          isPending={isSaving}
          onClick={onClose}
        />
      }
    >
      {/* Escape closes the editor, but not while a save runs, and not from
          the search, where Escape closes the list or clears the text. */}
      <div
        className="flex flex-col gap-4"
        onKeyDown={(event) => {
          const isFromSearch =
            event.target instanceof Node && pickerNode?.contains(event.target);
          if (event.key === 'Escape' && !isSaving && !isFromSearch) {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <ProjectSideRowsCard>
          {accepted.map((steward) => (
            <ProjectStewardRow
              key={steward.id}
              steward={steward}
              detail={steward.bio ?? undefined}
              // The last accepted steward stays: a project needs one.
              action={accepted.length > 1 ? renderRemoveButton(steward) : null}
            />
          ))}
          {pending.map((steward) => (
            <ProjectStewardRow
              key={steward.id}
              steward={steward}
              detail={tPage('stewardPendingStatus')}
              action={renderRemoveButton(steward)}
            />
          ))}
        </ProjectSideRowsCard>

        <div ref={setPickerNode} className="flex flex-col gap-2">
          <FieldLabel htmlFor={inputId}>{t('addLabel')}</FieldLabel>
          {isFull ? (
            <p id={hintId} className="text-base text-muted-foreground">
              {t('maxReached', { count: PROJECT_STEWARDS_MAX_COUNT })}
            </p>
          ) : (
            <>
              <StewardOrganizationPicker
                excludedProfileIds={linkedProfileIds}
                inputId={inputId}
                hintId={hintId}
                onSelect={handleAdd}
                inviteLabel={t('inviteOrganizationAction')}
                onInvite={() => showNotBuiltYet('page_steward_invite_email')}
              />
              <FieldDescription id={hintId}>{t('addHint')}</FieldDescription>
            </>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
    </ProjectSideSection>
  );
};

/**
 * The add and remove mutations. On success the page shows the saved stewards
 * and refetches the History at once; the realtime channel then refreshes
 * `projects.get`, with `access`.
 */
const useProjectStewardsMutations = (project: ProjectWithAccess) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();

  const handlers = {
    onSuccess: ({ stewards }: Pick<Project, 'stewards'>) => {
      utils.projects.get.setData({ slug: project.slug }, (current) =>
        current ? { ...current, stewards } : current,
      );
      void utils.projects.listHistory.invalidate({ projectId: project.id });
    },
    onError: (error: unknown) => {
      logger.error('Project steward change failed', {
        error,
        projectId: project.id,
      });
      toast.error(t('saveError'));
    },
  };

  return {
    addStewards: trpc.projects.addStewards.useMutation(handlers),
    removeStewards: trpc.projects.removeStewards.useMutation(handlers),
  };
};
