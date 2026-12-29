'use client';

import {
  type LocationData,
  parseProposalData,
  projectLocationSchema,
} from '@op/common/client';
import { FieldDescription } from '@op/sense/Field';
import { OptionBox } from '@op/sense/OptionBox';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';

import { useTranslations } from '@/lib/i18n';

import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { getLocationLabel } from '@/components/decisions/location/getLocationLabel';
import { useMapStyleUrl } from '@/components/decisions/location/mapConfig';

import { ProjectLocationField } from '../CreateProjectWizard/ProjectLocationField';
import type { ProjectSourceProposal } from './proposalRows';

/** A distinct place that one or more picked proposals named. */
export type ProposalPlace = {
  key: string;
  location: LocationData;
  /** The title of the first picked proposal that named the place. */
  proposalTitle: string;
};

/** The radio value of the "Somewhere else" card. */
export const ELSEWHERE_CHOICE = 'elsewhere';

/**
 * The place of the combined project: one of the places the picked proposals
 * named, or a place found with the search under "Somewhere else".
 */
export function CombinedProjectLocation({
  places,
  choice,
  onChoiceChange,
  elsewhereLocation,
  onElsewhereLocationChange,
  labelId,
  disabled,
}: {
  places: ProposalPlace[];
  /** The key of the checked card. Null when no card is checked. */
  choice: string | null;
  onChoiceChange: (choice: string) => void;
  elsewhereLocation: LocationData | null;
  onElsewhereLocationChange: (location: LocationData | null) => void;
  /** Id of the heading that names the group. */
  labelId: string;
  disabled: boolean;
}) {
  const t = useTranslations('projects.bulkCreate');
  const tWizard = useTranslations('projects.createWizard');
  const styleUrl = useMapStyleUrl();
  const hintId = `${labelId}-hint`;
  const chosenPlace = places.find(({ key }) => key === choice);

  return (
    <div className="flex flex-col gap-3">
      {chosenPlace ? (
        <div className="overflow-hidden rounded-lg border bg-background">
          <MapCanvas
            styleUrl={styleUrl}
            center={chosenPlace.location}
            marker={chosenPlace.location}
            ariaLabel={tWizard('locationMapLabel', {
              place: getLocationLabel(chosenPlace.location),
            })}
            className="h-42 sm:h-42"
          />
        </div>
      ) : null}
      <RadioGroup
        name="combined-project-location"
        aria-labelledby={labelId}
        aria-describedby={hintId}
        value={choice}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onChoiceChange(next);
          }
        }}
        disabled={disabled}
        className="gap-3"
      >
        {places.map((place, index) => {
          const id = `combined-project-location-${index}`;

          return (
            <OptionBox
              key={place.key}
              htmlFor={id}
              control={<RadioGroupItem id={id} value={place.key} />}
              label={getLocationLabel(place.location)}
              description={t.rich('combinedLocationFromProposal', {
                title: place.proposalTitle,
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })}
              className="bg-background not-has-data-checked:hover:bg-muted"
            />
          );
        })}
        <OptionBox
          htmlFor="combined-project-location-elsewhere"
          control={
            <RadioGroupItem
              id="combined-project-location-elsewhere"
              value={ELSEWHERE_CHOICE}
            />
          }
          label={
            elsewhereLocation
              ? getLocationLabel(elsewhereLocation)
              : t('combinedLocationElsewhereLabel')
          }
          description={
            elsewhereLocation
              ? t('combinedLocationElsewhereChosenDescription')
              : t('combinedLocationElsewhereDescription')
          }
          className="bg-background not-has-data-checked:hover:bg-muted"
        />
      </RadioGroup>
      {choice === ELSEWHERE_CHOICE ? (
        <ProjectLocationField
          value={elsewhereLocation}
          onChange={onElsewhereLocationChange}
          hintId={hintId}
          labelId={labelId}
          disabled={disabled}
        />
      ) : null}
      <FieldDescription id={hintId}>
        {places.length > 0
          ? t('combinedLocationHint')
          : t('combinedNoLocationHint')}
      </FieldDescription>
    </div>
  );
}

/**
 * The distinct places the proposals named, in the order of the proposals. A
 * place the project could not store is left out.
 */
export const getProposalPlaces = ({
  proposals,
  titles,
}: {
  proposals: ProjectSourceProposal[];
  /** The display title of each proposal, by id. */
  titles: Map<string, string>;
}): ProposalPlace[] => {
  const places = new Map<string, ProposalPlace>();

  for (const proposal of proposals) {
    const parsed = projectLocationSchema.safeParse(
      parseProposalData(proposal.proposalData).location ?? null,
    );
    const location = parsed.success ? parsed.data : null;
    if (!location) {
      continue;
    }

    const key = location.placeId ?? `${location.lat},${location.lng}`;
    if (!places.has(key)) {
      places.set(key, {
        key,
        location,
        proposalTitle: titles.get(proposal.id) ?? '',
      });
    }
  }

  return [...places.values()];
};
