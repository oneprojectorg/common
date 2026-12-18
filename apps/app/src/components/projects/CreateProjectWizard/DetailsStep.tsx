'use client';

import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  PROJECT_WEBSITE_MAX_LENGTH,
} from '@op/common/client';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@op/sense/Field';
import { Header2 } from '@op/sense/Header';
import { Input } from '@op/sense/Input';
import { Textarea } from '@op/sense/Textarea';
import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import { StepHeading } from '@/components/decisions/CreateProcessWizard/StepHeading';

import { ProjectCoverField } from './ProjectCoverField';
import { ProjectLocationField } from './ProjectLocationField';
import {
  type ProjectSteward,
  ProjectStewardsField,
} from './ProjectStewardsField';
import { ProjectUpdateCadenceField } from './ProjectUpdateCadenceField';
import { ProjectVisibilityField } from './ProjectVisibilityField';
import type { DetailsErrors, ProjectDetails } from './flow';

export const NAME_INPUT_ID = 'project-name';
export const WEBSITE_INPUT_ID = 'project-website';

const NAME_ERROR_ID = 'project-name-error';
const WEBSITE_HINT_ID = 'project-website-hint';
const WEBSITE_ERROR_ID = 'project-website-error';
const DEFAULT_CADENCE_MONTHS = 3;

export function DetailsStep({
  details,
  errors,
  stewards,
  onEdit,
  onNotBuilt,
  disabled,
}: {
  details: ProjectDetails;
  errors: DetailsErrors;
  stewards: ProjectSteward[];
  onEdit: (patch: Partial<ProjectDetails>) => void;
  /** Called by the parts of the form that have no backend yet. */
  onNotBuilt: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');

  return (
    <div className="flex flex-col gap-8">
      <StepHeading
        title={t('detailsHeading')}
        description={t('detailsDescription')}
      />

      <DetailsGroup id="project-group-details" title={t('detailsGroupTitle')}>
        <div className="flex flex-col gap-5">
          <Field data-invalid={errors.name ? true : undefined}>
            <FieldLabel htmlFor={NAME_INPUT_ID}>{t('nameLabel')}</FieldLabel>
            <Input
              id={NAME_INPUT_ID}
              value={details.name}
              onChange={(event) => onEdit({ name: event.target.value })}
              placeholder={t('namePlaceholder')}
              maxLength={PROJECT_NAME_MAX_LENGTH}
              autoComplete="off"
              dir="auto"
              disabled={disabled}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? NAME_ERROR_ID : undefined}
            />
            <div aria-live="polite">
              <FieldError id={NAME_ERROR_ID}>
                {errors.name ? t('nameRequiredError') : null}
              </FieldError>
            </div>
          </Field>

          <Field>
            <FieldLabel htmlFor="project-description">
              {t('descriptionLabel')}
            </FieldLabel>
            <Textarea
              id="project-description"
              value={details.description}
              onChange={(event) => onEdit({ description: event.target.value })}
              placeholder={t('descriptionPlaceholder')}
              maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
              disabled={disabled}
            />
          </Field>

          <ProjectCoverField
            file={details.coverFile}
            onChange={(coverFile) => onEdit({ coverFile })}
          />

          <Field data-invalid={errors.website ? true : undefined}>
            <FieldLabel htmlFor={WEBSITE_INPUT_ID}>
              {t('websiteLabel')}
            </FieldLabel>
            <Input
              id={WEBSITE_INPUT_ID}
              type="url"
              value={details.website}
              onChange={(event) => onEdit({ website: event.target.value })}
              placeholder={t('websitePlaceholder')}
              maxLength={PROJECT_WEBSITE_MAX_LENGTH}
              autoComplete="off"
              dir="ltr"
              disabled={disabled}
              aria-invalid={errors.website ? true : undefined}
              aria-describedby={
                errors.website
                  ? `${WEBSITE_HINT_ID} ${WEBSITE_ERROR_ID}`
                  : WEBSITE_HINT_ID
              }
            />
            <FieldDescription id={WEBSITE_HINT_ID}>
              {t('websiteHint')}
            </FieldDescription>
            <div aria-live="polite">
              <FieldError id={WEBSITE_ERROR_ID}>
                {errors.website ? t('websiteInvalidError') : null}
              </FieldError>
            </div>
          </Field>
        </div>
      </DetailsGroup>

      <DetailsGroup id="project-group-location" title={t('locationGroupTitle')}>
        <div className="flex flex-col gap-2">
          <ProjectLocationField
            value={details.location}
            onChange={(location) => onEdit({ location })}
          />
          <FieldDescription>{t('locationHint')}</FieldDescription>
        </div>
      </DetailsGroup>

      <DetailsGroup id="project-group-stewards" title={t('stewardsGroupTitle')}>
        <ProjectStewardsField
          stewards={stewards}
          onAddOrganization={onNotBuilt}
        />
      </DetailsGroup>

      <DetailsGroup
        id="project-group-visibility"
        title={t('visibilityGroupTitle')}
      >
        <ProjectVisibilityField
          visibility="public"
          onChangeRequest={onNotBuilt}
        />
      </DetailsGroup>

      <DetailsGroup id="project-group-updates" title={t('updatesGroupTitle')}>
        <ProjectUpdateCadenceField
          cadenceMonths={DEFAULT_CADENCE_MONTHS}
          onChangeRequest={onNotBuilt}
        />
      </DetailsGroup>
    </div>
  );
}

function DetailsGroup({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <Header2 id={id} className="text-title">
        {title}
      </Header2>
      {children}
    </section>
  );
}
