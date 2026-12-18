import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ProjectWithAccess } from '@op/api/encoders';
import { DropdownMenuItem } from '@op/sense/DropdownMenu';
import { Suspense } from 'react';
import { LuArchive, LuTrash2 } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { getProjectRemoveItem } from './projectEdit';
import { useNotBuiltYet } from './useNotBuiltYet';

/**
 * The More menu item that removes the project. A project with updates offers
 * Archive instead, which is not built.
 */
export const ProjectRemoveMenuItem = ({
  project,
  onRemoveSelect,
}: {
  project: ProjectWithAccess;
  onRemoveSelect: () => void;
}) => {
  if (!project.access.delete) {
    return null;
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
        />
      </Suspense>
    </APIErrorBoundary>
  );
};

const ProjectRemoveMenuItemSuspense = ({
  project,
  onRemoveSelect,
}: {
  project: ProjectWithAccess;
  onRemoveSelect: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const showNotBuiltYet = useNotBuiltYet();
  const [posts] = trpc.posts.listProfilePosts.useSuspenseQuery({
    profileId: project.profileId,
    limit: 1,
  });

  const item = getProjectRemoveItem(posts.items.length > 0);

  if (item === 'archive') {
    return (
      <DropdownMenuItem onClick={() => showNotBuiltYet('page_archive')}>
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
      <LuTrash2 aria-hidden />
      {t('removeAction')}
    </DropdownMenuItem>
  );
};
