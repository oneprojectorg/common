import type { ProjectWithAccess } from '@op/api/encoders';
import type { LocationData } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { FieldDescription, FieldLabel } from '@op/sense/Field';
import { useEffect, useId, useRef, useState } from 'react';
import { LuPencil, LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { LocationSearchField } from '@/components/decisions/location/LocationSearchField';

import { getProcessProjectsMapPath } from '../ProcessProjects/processProjectsView';
import { PendingIcon } from './PendingIcon';
import {
  ProjectLocationAddress,
  ProjectLocationCard,
  ProjectLocationMapCard,
} from './ProjectLocationCard';
import { ProjectSideAction, ProjectSideSection } from './ProjectSideSection';
import type { ProjectEditProps } from './projectEdit';
import { useEditActionFocus } from './useEditActionFocus';
import { useUpdateProject } from './useUpdateProject';

type FocusTarget = 'remove' | 'search';

/** The Location section, with its edit mode for a viewer who can update. */
export const ProjectLocationSection = ({
  project,
  isEditing,
  canStartEditing,
  onEditingChange,
}: {
  project: ProjectWithAccess;
} & ProjectEditProps) => {
  const t = useTranslations('projects.edit');
  const tRoot = useTranslations();
  const canEdit = project.access.update;
  const { editActionRef, closeEditing } = useEditActionFocus({
    isEditing,
    onEditingChange,
  });

  if (isEditing && canEdit) {
    return <ProjectLocationEditor project={project} onClose={closeEditing} />;
  }

  let action;
  if (canEdit && canStartEditing) {
    action = project.location ? (
      <ProjectSideAction
        ref={editActionRef}
        icon={<LuPencil aria-hidden />}
        label={tRoot('Edit')}
        onClick={() => onEditingChange(true)}
      />
    ) : (
      <ProjectSideAction
        ref={editActionRef}
        icon={<LuPlus aria-hidden />}
        label={t('addLocationAction')}
        onClick={() => onEditingChange(true)}
      />
    );
  }

  return (
    <ProjectLocationCard
      location={project.location}
      canEdit={canEdit}
      action={action}
      processMap={
        project.process?.slug
          ? {
              href: getProcessProjectsMapPath({
                processSlug: project.process.slug,
                projectSlug: project.slug,
              }),
              processName: project.process.name,
            }
          : undefined
      }
    />
  );
};

/** Adding or removing the place saves at once. */
const ProjectLocationEditor = ({
  project,
  onClose,
}: {
  project: ProjectWithAccess;
  onClose: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const tPage = useTranslations('projects.page');
  const tRoot = useTranslations();
  const labelId = useId();
  const inputId = useId();
  const hintId = useId();
  const update = useUpdateProject(project);
  const removeButtonRef = useRef<HTMLButtonElement>(null);
  const [searchNode, setSearchNode] = useState<HTMLDivElement | null>(null);
  // The search is the first field, so it takes focus when the editor opens.
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>('search');
  const { location } = project;

  // `searchNode` changes when the search remounts, so the new input gets focus.
  useEffect(() => {
    if (focusTarget === 'remove') {
      removeButtonRef.current?.focus();
    } else if (focusTarget === 'search') {
      document.getElementById(inputId)?.focus();
    }
  }, [focusTarget, searchNode, inputId]);

  const handleSelect = (nextLocation: LocationData) => {
    if (update.isPending) {
      return;
    }

    update.mutate(
      { projectId: project.id, location: nextLocation },
      { onSuccess: () => setFocusTarget('remove') },
    );
  };

  const handleRemove = () => {
    if (update.isPending) {
      return;
    }

    update.mutate(
      { projectId: project.id, location: null },
      { onSuccess: () => setFocusTarget('search') },
    );
  };

  return (
    <ProjectSideSection
      title={tPage('locationHeading')}
      action={
        <ProjectSideAction
          icon={<LuPencil aria-hidden />}
          label={tRoot('Done')}
          isPending={update.isPending}
          onClick={onClose}
        />
      }
    >
      {/* Escape closes the editor, but not while a save runs, and not from
          the search, where Escape closes the list of places. */}
      <div
        onKeyDown={(event) => {
          const isFromSearch =
            event.target instanceof Node && searchNode?.contains(event.target);
          if (event.key === 'Escape' && !update.isPending && !isFromSearch) {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <ProjectLocationMapCard location={location}>
          {location ? (
            <div className="flex items-center gap-2">
              {location.address ? (
                <ProjectLocationAddress address={location.address} />
              ) : (
                <span className="flex-1" />
              )}
              <Button
                ref={removeButtonRef}
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                aria-label={
                  location.address
                    ? t('removePlaceLabel', { place: location.address })
                    : undefined
                }
                aria-busy={update.isPending || undefined}
                onClick={handleRemove}
              >
                <PendingIcon isPending={update.isPending}>{null}</PendingIcon>
                {tRoot('Remove')}
              </Button>
            </div>
          ) : null}

          {/* The key resets the search after each change of place. */}
          <div
            key={location?.placeId ?? 'none'}
            ref={setSearchNode}
            className="flex flex-col gap-2"
          >
            <FieldLabel id={labelId} htmlFor={inputId}>
              {location ? t('locationChangeLabel') : t('locationSearchLabel')}
            </FieldLabel>
            <LocationSearchField
              inputId={inputId}
              labelId={labelId}
              hintId={hintId}
              placeholder={t('locationSearchPlaceholder')}
              resultLayout="place"
              onSelect={handleSelect}
              center={
                location ? { lng: location.lng, lat: location.lat } : undefined
              }
            />
            <FieldDescription id={hintId}>{t('locationHint')}</FieldDescription>
          </div>
        </ProjectLocationMapCard>
      </div>
    </ProjectSideSection>
  );
};
