import type { ProjectWithAccess } from '@op/api/encoders';
import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_WEBSITE_MAX_LENGTH,
} from '@op/common/client';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { Textarea } from '@op/sense/Textarea';
import { useEffect, useId, useRef, useState } from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { formatBudget } from '@/components/decisions/BudgetDisplay';

import { ProjectAboutCard } from './ProjectAboutCard';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';
import { type ProjectEditProps, getAboutUpdate } from './projectEdit';
import { useEditActionFocus } from './useEditActionFocus';
import { useUpdateProject } from './useUpdateProject';

/** The About section, with its edit mode for a viewer who can update. */
export const ProjectAboutSection = ({
  project,
  isEditing,
  canStartEditing,
  onEditingChange,
}: {
  project: ProjectWithAccess;
} & ProjectEditProps) => {
  const tRoot = useTranslations();
  const canEdit = project.access.update;
  const { editActionRef, closeEditing } = useEditActionFocus({
    isEditing,
    onEditingChange,
  });

  if (isEditing && canEdit) {
    return <ProjectAboutEditor project={project} onClose={closeEditing} />;
  }

  return (
    <ProjectAboutCard
      description={project.description}
      website={project.website}
      amount={formatBudget(project.amount) ?? undefined}
      categories={project.categories}
      canEdit={canEdit}
      action={
        canEdit && canStartEditing ? (
          <ProjectSideAction
            ref={editActionRef}
            icon={<LuPencil aria-hidden />}
            label={tRoot('Edit')}
            onClick={() => onEditingChange(true)}
          />
        ) : undefined
      }
    />
  );
};

const ProjectAboutEditor = ({
  project,
  onClose,
}: {
  project: ProjectWithAccess;
  onClose: () => void;
}) => {
  const t = useTranslations('projects.edit');
  const tPage = useTranslations('projects.page');
  const tRoot = useTranslations();
  const descriptionId = useId();
  const linkId = useId();
  const linkHintId = useId();
  const linkErrorId = useId();
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState(project.description ?? '');
  const [website, setWebsite] = useState(project.website ?? '');
  const [linkError, setLinkError] = useState<'linkInvalid' | null>(null);
  const update = useUpdateProject(project);

  useEffect(() => {
    descriptionRef.current?.focus();
  }, []);

  const handleDone = () => {
    const result = getAboutUpdate({ description, website, project });

    if (!result.ok) {
      setLinkError(result.errors.website);
      linkRef.current?.focus();
      return;
    }

    setLinkError(null);
    if (Object.keys(result.changes).length === 0) {
      onClose();
      return;
    }

    update.mutate(
      { projectId: project.id, ...result.changes },
      { onSuccess: onClose },
    );
  };

  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !update.isPending) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <ProjectSideSection
        title={tPage('aboutHeading')}
        action={
          <ProjectSideAction
            icon={<LuPencil aria-hidden />}
            label={tRoot('Done')}
            isPending={update.isPending}
            onClick={handleDone}
          />
        }
      >
        <ProjectSideCard>
          <Field>
            <FieldLabel htmlFor={descriptionId}>
              {tRoot('Description')}
            </FieldLabel>
            <Textarea
              ref={descriptionRef}
              id={descriptionId}
              rows={6}
              className="field-sizing-fixed"
              value={description}
              maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
              placeholder={t('descriptionPlaceholder')}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <Field data-invalid={linkError ? true : undefined}>
            <FieldLabel htmlFor={linkId}>{tPage('linkLabel')}</FieldLabel>
            <Input
              ref={linkRef}
              id={linkId}
              type="url"
              value={website}
              maxLength={PROJECT_WEBSITE_MAX_LENGTH}
              placeholder={t('linkPlaceholder')}
              aria-describedby={
                linkError ? `${linkHintId} ${linkErrorId}` : linkHintId
              }
              aria-invalid={linkError ? true : undefined}
              onChange={(event) => setWebsite(event.target.value)}
            />
            <FieldDescription id={linkHintId}>{t('linkHint')}</FieldDescription>
            <FieldError id={linkErrorId}>
              {linkError ? t(linkError) : null}
            </FieldError>
          </Field>
        </ProjectSideCard>
      </ProjectSideSection>
    </div>
  );
};
