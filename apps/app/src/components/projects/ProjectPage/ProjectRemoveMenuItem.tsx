import type { ProjectWithAccess } from '@op/api/encoders';
import { DropdownMenuItem } from '@op/sense/DropdownMenu';
import { LuArchive, LuArchiveRestore, LuTrash } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { trackProjectArchiveStarted } from './projectAnalytics';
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

  if (project.updateCount > 0) {
    return <ProjectArchiveItem project={project} onSelect={onArchiveSelect} />;
  }

  return <ProjectRemoveItem onSelect={onRemoveSelect} />;
};

const ProjectArchiveItem = ({
  project,
  onSelect,
}: {
  project: ProjectWithAccess;
  onSelect: () => void;
}) => {
  const t = useTranslations('projects.edit');

  return (
    <DropdownMenuItem
      onClick={() => {
        trackProjectArchiveStarted({ projectId: project.id });
        onSelect();
      }}
    >
      <LuArchive aria-hidden />
      {t('archiveAction')}
    </DropdownMenuItem>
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

const ProjectRemoveItem = ({ onSelect }: { onSelect: () => void }) => {
  const t = useTranslations('projects.edit');

  return (
    <DropdownMenuItem onClick={onSelect}>
      <LuTrash aria-hidden />
      {t('removeAction')}
    </DropdownMenuItem>
  );
};
