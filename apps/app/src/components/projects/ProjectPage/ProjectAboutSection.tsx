import type { ProjectWithAccess } from '@op/api/encoders';
import { PROJECT_DESCRIPTION_MAX_LENGTH } from '@op/common/client';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { Textarea } from '@op/sense/Textarea';
import { useId, useState } from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectAboutCard } from './ProjectAboutCard';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';
import { getAboutUpdate } from './projectEdit';
import { useUpdateProject } from './useUpdateProject';

type AboutErrors = Extract<
  ReturnType<typeof getAboutUpdate>,
  { ok: false }
>['errors'];

/** The About section, with its edit mode for a viewer who can update. */
export const ProjectAboutSection = ({
  project,
  isEditing,
  onEditingChange,
}: {
  project: ProjectWithAccess;
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
}) => {
  const tRoot = useTranslations();
  const canEdit = project.access.update;

  if (isEditing && canEdit) {
    return (
      <ProjectAboutEditor
        project={project}
        onClose={() => onEditingChange(false)}
      />
    );
  }

  return (
    <ProjectAboutCard
      description={project.description}
      website={project.website}
      canEdit={canEdit}
      action={
        canEdit ? (
          <ProjectSideAction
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
  const [description, setDescription] = useState(project.description ?? '');
  const [website, setWebsite] = useState(project.website ?? '');
  const [errors, setErrors] = useState<AboutErrors>({});
  const update = useUpdateProject(project);

  const handleDone = () => {
    const result = getAboutUpdate({ description, website, project });

    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setErrors({});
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
        <Field data-invalid={errors.description ? true : undefined}>
          <FieldLabel htmlFor={descriptionId}>
            {tRoot('Description')}
          </FieldLabel>
          <Textarea
            id={descriptionId}
            rows={6}
            value={description}
            maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
            placeholder={t('descriptionPlaceholder')}
            aria-invalid={errors.description ? true : undefined}
            onChange={(event) => setDescription(event.target.value)}
          />
          <FieldError>
            {errors.description ? t(errors.description) : null}
          </FieldError>
        </Field>
        <Field data-invalid={errors.website ? true : undefined}>
          <FieldLabel htmlFor={linkId}>{tPage('linkLabel')}</FieldLabel>
          <Input
            id={linkId}
            type="url"
            value={website}
            placeholder={t('linkPlaceholder')}
            aria-describedby={linkHintId}
            aria-invalid={errors.website ? true : undefined}
            onChange={(event) => setWebsite(event.target.value)}
          />
          <FieldDescription id={linkHintId}>{t('linkHint')}</FieldDescription>
          <FieldError>{errors.website ? t(errors.website) : null}</FieldError>
        </Field>
      </ProjectSideCard>
    </ProjectSideSection>
  );
};
