import { type LocationData, createProjectInputSchema } from '@op/common/client';

import type { ProjectSteward } from './ProjectStewardsField';

export interface CreateProjectValues {
  stewardProfileIds: string[];
  /** The organizations to ask to co-steward once the project exists. */
  askedStewardProfileIds: string[];
  name: string;
  description?: string;
  website?: string;
  location?: LocationData;
  coverFile?: File;
}

export type ProjectSource = 'proposal' | 'scratch';

export type WizardScreen = 'source' | 'details';

export interface ProjectCover {
  file: File;
  /** An object URL for the local preview. Whoever replaces it revokes it. */
  previewUrl: string;
}

export interface ProjectDetails {
  /** The profile ids of the organizations that will steward the project. */
  stewardProfileIds: string[];
  /** The organizations the person may not create in, asked to co-steward after the create. */
  askedStewards: ProjectSteward[];
  name: string;
  description: string;
  website: string;
  location: LocationData | null;
  cover: ProjectCover | null;
}

export interface WizardState {
  screen: WizardScreen;
  source: ProjectSource | null;
  details: ProjectDetails;
  /** False while the prefilled details show as a closed card. */
  areDetailsOpen: boolean;
}

export type WizardAction =
  | { type: 'chooseSource'; source: ProjectSource }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'openDetails' }
  | { type: 'editDetails'; patch: Partial<ProjectDetails> };

export interface DetailsErrors {
  website?: 'websiteInvalid';
}

/** The details a project made from a proposal starts with. */
export type ProposalPrefill = Pick<
  ProjectDetails,
  'name' | 'description' | 'location'
>;

/** From scratch is two steps; from a selected proposal, the details alone. */
export function getTotalSteps(source: ProjectSource | null): number {
  return source === 'proposal' ? 1 : 2;
}

/** With `prefill`, the wizard opens on the details of a selected proposal. */
export function getInitialState({
  stewardProfileId,
  prefill,
}: {
  stewardProfileId: string;
  prefill?: ProposalPrefill;
}): WizardState {
  return {
    screen: prefill ? 'details' : 'source',
    source: prefill ? 'proposal' : null,
    areDetailsOpen: !prefill,
    details: {
      stewardProfileIds: [stewardProfileId],
      askedStewards: [],
      name: '',
      description: '',
      website: '',
      location: null,
      cover: null,
      ...prefill,
    },
  };
}

export function wizardReducer(
  state: WizardState,
  action: WizardAction,
): WizardState {
  switch (action.type) {
    case 'chooseSource':
      return { ...state, source: action.source };
    case 'next':
      // Only from scratch continues; the proposal path stays on step 1.
      if (state.screen === 'source' && state.source === 'scratch') {
        return { ...state, screen: 'details' };
      }

      return state;
    case 'back':
      return { ...state, screen: 'source' };
    case 'openDetails':
      return { ...state, areDetailsOpen: true };
    case 'editDetails':
      return { ...state, details: { ...state.details, ...action.patch } };
  }
}

export function stepOf({ screen, source }: WizardState): number {
  if (screen === 'details' && source !== 'proposal') {
    return 2;
  }

  return 1;
}

export function progressPercent(state: WizardState): number {
  return Math.round((stepOf(state) / getTotalSteps(state.source)) * 100);
}

/**
 * The chosen stewards that the person may still create in, in their order.
 * With none left, the default steward.
 */
export function getAvailableStewardProfileIds({
  stewards,
  stewardProfileIds,
  defaultStewardProfileId,
}: {
  stewards: Array<{ id: string }>;
  stewardProfileIds: string[];
  defaultStewardProfileId: string;
}): string[] {
  const availableIds = new Set(stewards.map(({ id }) => id));
  const available = stewardProfileIds.filter((id) => availableIds.has(id));

  return available.length > 0 ? available : [defaultStewardProfileId];
}

export function isNameMissing(details: ProjectDetails): boolean {
  return !createProjectInputSchema.shape.name.safeParse(details.name).success;
}

export function getDetailsErrors(details: ProjectDetails): DetailsErrors {
  const errors: DetailsErrors = {};
  const website = details.website.trim();

  if (
    website.length > 0 &&
    !createProjectInputSchema.shape.website.safeParse(website).success
  ) {
    errors.website = 'websiteInvalid';
  }

  return errors;
}

export function getCreateProjectValues(
  details: ProjectDetails,
): CreateProjectValues {
  const description = details.description.trim();
  const website = details.website.trim();

  return {
    stewardProfileIds: details.stewardProfileIds,
    askedStewardProfileIds: details.askedStewards.map(({ id }) => id),
    name: details.name.trim(),
    description: description || undefined,
    website: website || undefined,
    location: details.location ?? undefined,
    coverFile: details.cover?.file,
  };
}
