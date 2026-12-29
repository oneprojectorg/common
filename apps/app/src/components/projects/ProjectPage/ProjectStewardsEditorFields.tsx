'use client';

import { trpc } from '@op/api/client';
import type { Project, ProjectWithAccess } from '@op/api/encoders';
import { PROJECT_STEWARDS_MAX_COUNT } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { FieldDescription, FieldLabel } from '@op/sense/Field';
import { toast } from '@op/sense/Toast';
import { type Ref, useId, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { StewardOrganizationPicker } from '../StewardOrganizationPicker';
import { PendingIcon } from './PendingIcon';
import { ProjectSideRowsCard } from './ProjectSideSection';
import type { ProjectSteward } from './ProjectStewardLink';
import { ProjectStewardRow } from './ProjectStewardsCard';
import { getProjectStewardGroups } from './projectPageSections';

type ProjectStewardsMutations = ReturnType<typeof useProjectStewardsMutations>;

/**
 * The steward rows with Remove, and the search that adds an organization.
 * Each change saves at once.
 */
export const ProjectStewardsEditorFields = ({
  project,
  mutations,
  onInvite,
  pickerRef,
  getAcceptedStewardDetail = (steward) => steward.bio ?? undefined,
}: {
  project: ProjectWithAccess;
  mutations: ProjectStewardsMutations;
  /** Called when the person picks the invite-by-email row. */
  onInvite: () => void;
  /** The line under an accepted steward's name. Omit for the organization's bio. */
  getAcceptedStewardDetail?: (steward: ProjectSteward) => string | undefined;
  /** The block around the search, so a parent can tell keys pressed in it. */
  pickerRef?: Ref<HTMLDivElement>;
}) => {
  const t = useTranslations('projects.stewards');
  const tPage = useTranslations('projects.page');
  const tRoot = useTranslations();
  const inputId = useId();
  const hintId = useId();
  const [announcement, setAnnouncement] = useState('');
  const { addStewards, removeStewards, isSaving } = mutations;
  const { accepted, pending } = getProjectStewardGroups(project.stewards);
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
    <>
      <ProjectSideRowsCard>
        {accepted.map((steward) => (
          <ProjectStewardRow
            key={steward.id}
            steward={steward}
            detail={getAcceptedStewardDetail(steward)}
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

      <div ref={pickerRef} className="flex flex-col gap-2">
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
              onInvite={onInvite}
            />
            <FieldDescription id={hintId}>{t('addHint')}</FieldDescription>
          </>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </>
  );
};

/**
 * The add and remove mutations. On success the project shows the saved
 * stewards, and the History and the project lists, steward filters and status
 * counts refetch; the realtime channel then refreshes `projects.get`, with
 * `access`.
 */
export const useProjectStewardsMutations = (project: ProjectWithAccess) => {
  const t = useTranslations('projects.edit');
  const utils = trpc.useUtils();

  const handlers = {
    onSuccess: ({ stewards }: Pick<Project, 'stewards'>) => {
      utils.projects.get.setData({ slug: project.slug }, (current) =>
        current ? { ...current, stewards } : current,
      );
      void Promise.all([
        utils.projects.listHistory.invalidate({ projectId: project.id }),
        utils.projects.list.invalidate(),
        utils.projects.listStewards.invalidate(),
        utils.projects.getStatusCounts.invalidate(),
      ]);
    },
    onError: (error: unknown) => {
      logger.error('Project steward change failed', {
        error,
        projectId: project.id,
      });
      toast.error(t('saveError'));
    },
  };

  const addStewards = trpc.projects.addStewards.useMutation(handlers);
  const removeStewards = trpc.projects.removeStewards.useMutation(handlers);

  return {
    addStewards,
    removeStewards,
    isSaving: addStewards.isPending || removeStewards.isPending,
  };
};
