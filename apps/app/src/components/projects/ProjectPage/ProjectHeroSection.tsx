import { getPublicUrl } from '@/utils';
import type { ProjectWithAccess } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import { Header1 } from '@op/sense/Header';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { cn } from '@op/sense/lib/utils';
import { useRef, useState } from 'react';
import { LuMapPin, LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';
import { ProjectArchiveDialog } from './ProjectArchiveDialog';
import { ProjectCoverControl } from './ProjectCoverControl';
import { ProjectFollowButton } from './ProjectFollowButton';
import { ProjectFollowerCount } from './ProjectFollowerCount';
import { ProjectHero } from './ProjectHero';
import { ProjectMoreMenu } from './ProjectMoreMenu';
import { ProjectNameField } from './ProjectNameField';
import { ProjectRemoveDialog } from './ProjectRemoveDialog';
import { ProjectRemoveMenuItem } from './ProjectRemoveMenuItem';
import { ProjectStewardsLine } from './ProjectStewardsLine';
import { ProjectVisibilityTag } from './ProjectVisibilityTag';
import { type ProjectEditProps, getRenamedName } from './projectEdit';
import { getProjectStewardGroups } from './projectPageSections';
import { useEditActionFocus } from './useEditActionFocus';
import { useUpdateProject } from './useUpdateProject';

/**
 * The cover band with its actions: Follow for a participant, Edit for a viewer
 * who can update, and the More menu. In edit mode the name becomes a field.
 */
export const ProjectHeroSection = ({
  project,
  isEditing,
  canStartEditing,
  onEditingChange,
  onFollowersSelect,
  onRemoved,
}: {
  project: ProjectWithAccess;
  onFollowersSelect: () => void;
  onRemoved: () => void;
} & ProjectEditProps) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const moreMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const { editActionRef, closeEditing } = useEditActionFocus({
    isEditing,
    onEditingChange,
  });
  const canUpdate = project.access.update;
  const isEditorOpen = isEditing && canUpdate;
  const address = project.location?.address;
  const coverUrl = getPublicUrl(project.headerImage?.name);
  const hasCover = Boolean(coverUrl);

  const { accepted, pending } = getProjectStewardGroups(project.stewards);
  const [firstPending] = pending;

  const meta = [
    {
      key: 'stewards',
      node: <ProjectStewardsLine stewards={accepted} hasCover={hasCover} />,
      isShown: accepted.length > 0,
    },
    {
      key: 'pendingStewards',
      node: (
        <span>
          {t.rich('pendingStewardsAsked', {
            count: pending.length,
            name: firstPending?.name ?? '',
            bdi: (chunks) => <bdi>{chunks}</bdi>,
          })}
        </span>
      ),
      isShown: project.access.admin && firstPending !== undefined,
    },
    {
      key: 'followers',
      node: (
        <ProjectFollowerCount
          projectId={project.id}
          hasCover={hasCover}
          onSelect={onFollowersSelect}
        />
      ),
      isShown: true,
    },
    {
      key: 'visibility',
      node: isEditorOpen ? (
        <ProjectVisibilitySelect />
      ) : (
        <ProjectVisibilityTag visibility="public" />
      ),
      isShown: canUpdate,
    },
    {
      key: 'place',
      node: (
        <span className="flex items-center gap-1.5">
          <LuMapPin aria-hidden className="size-4" />
          <bdi>{address}</bdi>
        </span>
      ),
      isShown: Boolean(address),
    },
  ].filter((item) => item.isShown);

  if (isEditorOpen) {
    return (
      <ProjectHeroEditor
        project={project}
        coverUrl={coverUrl}
        meta={meta}
        onClose={closeEditing}
      />
    );
  }

  return (
    <>
      <ProjectHero
        coverUrl={coverUrl}
        heading={
          canUpdate && canStartEditing ? (
            <Header1>
              <ProjectRenameButton
                name={project.name}
                hasCover={hasCover}
                onClick={() => onEditingChange(true)}
              />
            </Header1>
          ) : (
            <Header1>{project.name}</Header1>
          )
        }
        meta={meta}
        actions={
          <>
            {canUpdate ? (
              canStartEditing ? (
                <Button
                  ref={editActionRef}
                  variant="outline"
                  onClick={() => onEditingChange(true)}
                >
                  <LuPencil aria-hidden data-icon="inline-start" />
                  {tRoot('Edit')}
                </Button>
              ) : null
            ) : (
              <ProjectFollowButton project={project} hasCover={hasCover} />
            )}
            <ProjectMoreMenu project={project} triggerRef={moreMenuTriggerRef}>
              <ProjectRemoveMenuItem
                project={project}
                onRemoveSelect={() => setIsRemoveOpen(true)}
                onArchiveSelect={() => setIsArchiveOpen(true)}
              />
            </ProjectMoreMenu>
          </>
        }
      />
      {project.access.delete ? (
        <>
          <ProjectRemoveDialog
            project={project}
            isOpen={isRemoveOpen}
            onOpenChange={setIsRemoveOpen}
            onRemoved={onRemoved}
            finalFocus={moreMenuTriggerRef}
          />
          <ProjectArchiveDialog
            project={project}
            isOpen={isArchiveOpen}
            onOpenChange={setIsArchiveOpen}
            finalFocus={moreMenuTriggerRef}
          />
        </>
      ) : null}
    </>
  );
};

/** The cover band in edit mode: the name field, the cover control and Done. */
const ProjectHeroEditor = ({
  project,
  coverUrl,
  meta,
  onClose,
}: {
  project: ProjectWithAccess;
  coverUrl?: string;
  meta: Parameters<typeof ProjectHero>[0]['meta'];
  onClose: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const tRoot = useTranslations();
  const [name, setName] = useState(project.name);
  const update = useUpdateProject(project);

  const handleDone = () => {
    if (update.isPending) {
      return;
    }

    const renamedName = getRenamedName({
      value: name,
      currentName: project.name,
    });
    if (renamedName === undefined) {
      onClose();
      return;
    }

    update.mutate(
      { projectId: project.id, name: renamedName },
      { onSuccess: onClose },
    );
  };

  const handleCancel = () => {
    if (!update.isPending) {
      onClose();
    }
  };

  return (
    <ProjectHero
      isEditing
      coverUrl={coverUrl}
      heading={
        <Header1>
          <ProjectNameField
            value={name}
            onChange={setName}
            onDone={handleDone}
            onCancel={handleCancel}
            hasCover={Boolean(coverUrl)}
          />
        </Header1>
      }
      meta={meta}
      actions={
        <>
          <ProjectCoverControl project={project} />
          <Button
            aria-busy={update.isPending || undefined}
            onClick={handleDone}
          >
            <PendingIcon isPending={update.isPending}>{null}</PendingIcon>
            {tRoot('Done')}
          </Button>
          <PendingStatus
            isPending={update.isPending}
            label={t('savingStatus')}
          />
        </>
      }
    />
  );
};

/** The name in the h1 for a viewer who can update it: a click starts a rename. */
const ProjectRenameButton = ({
  name,
  hasCover,
  onClick,
}: {
  name: string;
  hasCover: boolean;
  onClick: () => void;
}) => {
  const t = useTranslations('projects.edit');

  return (
    <Button
      variant="bare"
      title={t('renameTitle')}
      className={cn(
        '-mx-2 max-w-full cursor-text rounded-md px-2 text-start whitespace-normal',
        hasCover ? 'hover:bg-hero-foreground/10' : 'hover:bg-foreground/5',
      )}
      onClick={onClick}
    >
      {name}
    </Button>
  );
};

/** Who can see the project, in edit mode. Not built: it stays Public. */
const ProjectVisibilitySelect = () => {
  const t = useTranslations('projects.edit');
  const tPage = useTranslations('projects.page');
  const showNotBuiltYet = useNotBuiltYet();

  return (
    // The band sets the photo's light text; the select keeps its own surface.
    <NativeSelect
      size="sm"
      className="-my-1.5 text-foreground"
      value="public"
      aria-label={t('visibilityLabel')}
      onChange={() => showNotBuiltYet('page_visibility')}
    >
      <NativeSelectOption value="public">
        {tPage('visibilityPublic')}
      </NativeSelectOption>
      <NativeSelectOption value="private">
        {tPage('visibilityPrivate')}
      </NativeSelectOption>
    </NativeSelect>
  );
};
