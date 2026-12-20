import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { DropdownMenuItem } from '@op/sense/DropdownMenu';
import { Suspense } from 'react';
import { LuArchive, LuArchiveRestore, LuTrash } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { trackProjectArchiveStarted } from './projectAnalytics';
import { getProjectRemoveItem } from './projectEdit';
import { useRestoreProject } from './useRestoreProject';

/**
 * The More menu item that removes, archives or restores the project. An
 * archived project offers Restore. Otherwise a project with updates keeps its
 * record, so it offers Archive in place of Remove.
 */
export const ProjectRemoveMenuItem = ({
  project,
  onRemoveSelect,
  onArchiveSelect,
}: {
  project: ProjectWithAccess;
  onRemoveSelect: () => void;
  onArchiveSelect: () => void;
}) => {
  if (!project.access.delete) {
    return null;
  }

  if (project.status.kind === 'archived') {
    return <ProjectRestoreItem project={project} />;
  }

  // When the updates read fails, Remove shows disabled: it fails closed.
  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => <ProjectRemoveItem disabled />,
      }}
    >
      <Suspense fallback={<ProjectRemoveItem disabled />}>
        <ProjectRemoveMenuItemSuspense
          project={project}
          onRemoveSelect={onRemoveSelect}
          onArchiveSelect={onArchiveSelect}
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const ProjectRemoveMenuItemSuspense = ({
  project,
  onRemoveSelect,
  onArchiveSelect,
}: {
  project: ProjectWithAccess;
  onRemoveSelect: () => void;
  onArchiveSelect: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const [posts] = trpc.posts.listProfilePosts.useSuspenseQuery({
    profileId: project.profileId,
    limit: 1,
  });

  const item = getProjectRemoveItem(posts.items.length > 0);

  if (item === 'archive') {
    return (
      <DropdownMenuItem
        onClick={() => {
          trackProjectArchiveStarted({ projectId: project.id });
          onArchiveSelect();
        }}
      >
        <LuArchive aria-hidden />
        {t('archiveAction')}
      </DropdownMenuItem>
    );
  }

  return (
    <ProjectRemoveItem
      disabled={item === 'unavailable'}
      onSelect={onRemoveSelect}
    />
  );
};

const ProjectRestoreItem = ({ project }: { project: ProjectWithAccess }) => {
  const t = useTranslations('projects.edit');
  const { restore, isPending } = useRestoreProject(project);

  return (
    <DropdownMenuItem disabled={isPending} onClick={restore}>
      <LuArchiveRestore aria-hidden />
      {t('restoreAction')}
    </DropdownMenuItem>
  );
};

const ProjectRemoveItem = ({
  onSelect,
  disabled,
}: {
  onSelect?: () => void;
  disabled?: boolean;
}) => {
  const t = useTranslations('projects.edit');

  return (
    <DropdownMenuItem disabled={disabled} onClick={onSelect}>
      <LuTrash aria-hidden />
      {t('removeAction')}
    </DropdownMenuItem>
  );
};
