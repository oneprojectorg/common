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

import { UpdateCadenceField } from '../UpdateCadence/UpdateCadenceField';
import { trackUpdateCadencePickerOpened } from '../UpdateCadence/updateCadenceAnalytics';
import type { NotBuiltYetAction } from '../notBuiltYet';
import { ProjectCoverField } from './ProjectCoverField';
import { ProjectDetailsReview } from './ProjectDetailsReview';
import { ProjectLocationField } from './ProjectLocationField';
import {
  type ProjectSteward,
  ProjectStewardsField,
} from './ProjectStewardsField';
import { ProjectVisibilityField } from './ProjectVisibilityField';
import type { DetailsErrors, ProjectDetails, ProjectSource } from './flow';
import {
  trackProjectCreateStewardAdded,
  trackProjectCreateStewardRemoved,
} from './projectAnalytics';

export const NAME_INPUT_ID = 'project-name';
export const WEBSITE_INPUT_ID = 'project-website';

const WEBSITE_HINT_ID = 'project-website-hint';
const WEBSITE_ERROR_ID = 'project-website-error';
const LOCATION_HINT_ID = 'project-location-hint';
const LOCATION_GROUP_ID = 'project-group-location';

export function DetailsStep({
  details,
  source,
  stewardDescription,
  stewardsHint,
  followersDescription,
  phasesGroup,
  areDetailsOpen,
  onOpenDetails,
  errors,
  stewards,
  suggestedStewards,
  onEdit,
  onNotBuilt,
  disabled,
}: {
  details: ProjectDetails;
  /** Where the project comes from; a selected proposal fills the details. */
  source: ProjectSource | null;
  /** The line under each steward. Omit for "Steward. Your organization." */
  stewardDescription?: string;
  /** Help under the stewards. Omit for none. */
  stewardsHint?: string;
  /** The sentence on who will follow the project. Omit for none. */
  followersDescription?: string;
  /** The Phases group, last. Omit for none. */
  phasesGroup?: ReactNode;
  /** False shows the details as a closed card with "Edit details". */
  areDetailsOpen: boolean;
  onOpenDetails: () => void;
  errors: DetailsErrors;
  stewards: ProjectSteward[];
  /** Organizations the stewards field suggests. Omit for none. */
  suggestedStewards?: ProjectSteward[];
  onEdit: (patch: Partial<ProjectDetails>) => void;
  /** Called by the parts of the form that have no backend yet. */
  onNotBuilt: (action: NotBuiltYetAction) => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const tProposal = useTranslations('projects.fromProposal');
  const isFromProposal = source === 'proposal';

  return (
    <div className="flex flex-col gap-6">
      <StepHeading
        title={
          isFromProposal ? tProposal('detailsHeading') : t('detailsHeading')
        }
        description={
          isFromProposal
            ? [tProposal('detailsDescription'), followersDescription]
                .filter(Boolean)
                .join(' ')
            : t('detailsDescription')
        }
        align="start"
      />

      <DetailsGroup id="project-group-details" title={t('detailsGroupTitle')}>
        {areDetailsOpen ? (
          <div className="flex flex-col gap-6">
            <Field>
              <FieldLabel htmlFor={NAME_INPUT_ID}>{t('nameLabel')}</FieldLabel>
              <Input
                id={NAME_INPUT_ID}
                value={details.name}
                onChange={(event) => onEdit({ name: event.target.value })}
                placeholder={t('namePlaceholder')}
                maxLength={PROJECT_NAME_MAX_LENGTH}
                autoComplete="off"
                dir="auto"
                readOnly={disabled}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="project-description">
                {t('descriptionLabel')}
              </FieldLabel>
              <Textarea
                id="project-description"
                value={details.description}
                onChange={(event) =>
                  onEdit({ description: event.target.value })
                }
                placeholder={t('descriptionPlaceholder')}
                maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
                readOnly={disabled}
              />
            </Field>

            <ProjectCoverField
              cover={details.cover}
              onChange={(cover) => onEdit({ cover })}
              disabled={disabled}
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
                readOnly={disabled}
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
              <FieldError id={WEBSITE_ERROR_ID}>
                {errors.website ? t('websiteInvalidError') : null}
              </FieldError>
            </Field>
          </div>
        ) : (
          <ProjectDetailsReview
            details={details}
            onEdit={onOpenDetails}
            disabled={disabled}
          />
        )}
      </DetailsGroup>

      <DetailsGroup id={LOCATION_GROUP_ID} title={t('locationGroupTitle')}>
        <div className="flex flex-col gap-2">
          <ProjectLocationField
            value={details.location}
            onChange={(location) => onEdit({ location })}
            hintId={LOCATION_HINT_ID}
            labelId={LOCATION_GROUP_ID}
            disabled={disabled}
          />
          <FieldDescription id={LOCATION_HINT_ID}>
            {isFromProposal && details.location
              ? tProposal('locationHint')
              : t('locationHint')}
          </FieldDescription>
        </div>
      </DetailsGroup>

      <DetailsGroup id="project-group-stewards" title={t('stewardsGroupTitle')}>
        <ProjectStewardsField
          stewards={stewards}
          stewardProfileIds={details.stewardProfileIds}
          askedStewards={details.askedStewards}
          suggestedStewards={suggestedStewards}
          onAdd={(organization, origin) => {
            onEdit(
              stewards.some(({ id }) => id === organization.id)
                ? {
                    stewardProfileIds: [
                      ...details.stewardProfileIds,
                      organization.id,
                    ],
                  }
                : { askedStewards: [...details.askedStewards, organization] },
            );
            trackProjectCreateStewardAdded({
              stewardProfileId: organization.id,
              origin,
            });
          }}
          onRemove={(stewardProfileId) => {
            onEdit({
              stewardProfileIds: details.stewardProfileIds.filter(
                (id) => id !== stewardProfileId,
              ),
              askedStewards: details.askedStewards.filter(
                ({ id }) => id !== stewardProfileId,
              ),
            });
            trackProjectCreateStewardRemoved({ stewardProfileId });
          }}
          onInvite={() => onNotBuilt('wizard_steward_invite_email')}
          stewardDescription={stewardDescription}
          stewardsHint={stewardsHint}
          disabled={disabled}
        />
      </DetailsGroup>

      <DetailsGroup
        id="project-group-visibility"
        title={t('visibilityGroupTitle')}
      >
        <ProjectVisibilityField
          visibility="public"
          onChangeRequest={() => onNotBuilt('wizard_visibility')}
          disabled={disabled}
        />
      </DetailsGroup>

      <DetailsGroup id="project-group-updates" title={t('updatesGroupTitle')}>
        <UpdateCadenceField
          value={details.updateCadence}
          onChange={(updateCadence) => onEdit({ updateCadence })}
          today={new Date().toISOString().slice(0, 10)}
          idPrefix="project"
          onOpen={() =>
            trackUpdateCadencePickerOpened({ surface: 'create_project' })
          }
          disabled={disabled}
        />
      </DetailsGroup>

      {phasesGroup}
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
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <Header2 id={id} className="font-sans text-base font-strong">
        {title}
      </Header2>
      {children}
    </section>
  );
}
