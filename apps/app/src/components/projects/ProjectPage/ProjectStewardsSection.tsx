'use client';

import type { ProjectWithAccess } from '@op/api/encoders';
import { useState } from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import { ProjectSideAction, ProjectSideSection } from './ProjectSideSection';
import { ProjectStewardsCard } from './ProjectStewardsCard';
import {
  ProjectStewardsEditorFields,
  useProjectStewardsMutations,
} from './ProjectStewardsEditorFields';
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
    return <ProjectStewardsEditor project={project} onClose={closeEditing} />;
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
  onClose,
}: {
  project: ProjectWithAccess;
  onClose: () => void;
}) => {
  const tPage = useTranslations('projects.page');
  const tRoot = useTranslations();
  const showNotBuiltYet = useNotBuiltYet();
  const [pickerNode, setPickerNode] = useState<HTMLDivElement | null>(null);
  const mutations = useProjectStewardsMutations(project);

  return (
    <ProjectSideSection
      title={tPage('stewardsHeading')}
      action={
        <ProjectSideAction
          icon={<LuPencil aria-hidden />}
          label={tRoot('Done')}
          isPending={mutations.isSaving}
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
          if (event.key === 'Escape' && !mutations.isSaving && !isFromSearch) {
            event.preventDefault();
            onClose();
          }
        }}
      >
        <ProjectStewardsEditorFields
          project={project}
          mutations={mutations}
          pickerRef={setPickerNode}
          onInvite={() => showNotBuiltYet('page_steward_invite_email')}
        />
      </div>
    </ProjectSideSection>
  );
};
