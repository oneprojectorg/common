import { getPublicUrl } from '@/utils';
import type { ProjectWithAccess } from '@op/api/encoders';
import { PROJECT_NAME_MAX_LENGTH } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Header1 } from '@op/sense/Header';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { Textarea } from '@op/sense/Textarea';
import { useEffect, useState } from 'react';
import { LuMapPin, LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from './PendingIcon';
import { ProjectCoverControl } from './ProjectCoverControl';
import { ProjectFollowButton } from './ProjectFollowButton';
import { ProjectFollowerCount } from './ProjectFollowerCount';
import { ProjectHero } from './ProjectHero';
import { ProjectMoreMenu } from './ProjectMoreMenu';
import { ProjectRemoveDialog } from './ProjectRemoveDialog';
import { ProjectRemoveMenuItem } from './ProjectRemoveMenuItem';
import { ProjectStewardsLine } from './ProjectStewardsLine';
import { ProjectVisibilityTag } from './ProjectVisibilityTag';
import { getRenamedName, getTitleKeyAction } from './projectEdit';
import { useNotBuiltYet } from './useNotBuiltYet';
import { useUpdateProject } from './useUpdateProject';

/**
 * The cover band with its actions: Follow for a participant, Edit for a viewer
 * who can update, and the More menu. In edit mode the name becomes a field.
 */
export const ProjectHeroSection = ({
  project,
  isEditing,
  onEditingChange,
  onFollowersSelect,
  onRemoved,
}: {
  project: ProjectWithAccess;
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
  onFollowersSelect: () => void;
  onRemoved: () => void;
}) => {
  const tRoot = useTranslations();
  const [isRemoveOpen, setIsRemoveOpen] = useState(false);
  const canUpdate = project.access.update;
  const isEditorOpen = isEditing && canUpdate;
  const address = project.location?.address;
  const coverUrl = getPublicUrl(project.headerImage?.name);
  const hasCover = Boolean(coverUrl);

  const meta = [
    {
      key: 'stewards',
      node: (
        <ProjectStewardsLine stewards={project.stewards} hasCover={hasCover} />
      ),
      isShown: project.stewards.length > 0,
    },
    {
      key: 'followers',
      node: (
        <ProjectFollowerCount
          profileId={project.profileId}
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
        onClose={() => onEditingChange(false)}
      />
    );
  }

  return (
    <>
      <ProjectHero
        project={project}
        coverUrl={coverUrl}
        heading={<Header1>{project.name}</Header1>}
        meta={meta}
        actions={
          <>
            {canUpdate ? (
              <Button variant="outline" onClick={() => onEditingChange(true)}>
                <LuPencil aria-hidden data-icon="inline-start" />
                {tRoot('Edit')}
              </Button>
            ) : (
              <ProjectFollowButton project={project} hasCover={hasCover} />
            )}
            <ProjectMoreMenu project={project}>
              <ProjectRemoveMenuItem
                project={project}
                onRemoveSelect={() => setIsRemoveOpen(true)}
              />
            </ProjectMoreMenu>
          </>
        }
      />
      {project.access.delete ? (
        <ProjectRemoveDialog
          project={project}
          isOpen={isRemoveOpen}
          onOpenChange={setIsRemoveOpen}
          onRemoved={onRemoved}
        />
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
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);
  const update = useUpdateProject(project);

  // Focus the name with the caret at the end when the editor opens.
  useEffect(() => {
    if (!field) {
      return;
    }
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [field]);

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

  return (
    <ProjectHero
      project={project}
      coverUrl={coverUrl}
      heading={
        <Header1>
          <Textarea
            ref={setField}
            unstyled
            rows={1}
            spellCheck={false}
            value={name}
            maxLength={PROJECT_NAME_MAX_LENGTH}
            aria-label={t('nameLabel')}
            placeholder={t('namePlaceholder')}
            className="w-full resize-none bg-transparent"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              const action = getTitleKeyAction(event.key);
              if (action === 'done') {
                event.preventDefault();
                handleDone();
              } else if (action === 'cancel') {
                event.preventDefault();
                onClose();
              }
            }}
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
        </>
      }
    />
  );
};

/** Who can see the project, in edit mode. Not built: it stays Public. */
const ProjectVisibilitySelect = () => {
  const t = useTranslations('projects.edit');
  const tPage = useTranslations('projects.page');
  const showNotBuiltYet = useNotBuiltYet();

  return (
    <NativeSelect
      size="sm"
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
