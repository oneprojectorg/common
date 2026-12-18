import type { LocationData } from '@op/common/client';

export interface CreateProjectValues {
  name: string;
  description?: string;
  website?: string;
  location?: LocationData;
  coverFile?: File;
}

export type ProjectSource = 'proposal' | 'scratch';

export type WizardScreen = 'source' | 'details';

export interface ProjectDetails {
  name: string;
  description: string;
  website: string;
  location: LocationData | null;
  coverFile: File | null;
}

export interface WizardState {
  screen: WizardScreen;
  source: ProjectSource | null;
  details: ProjectDetails;
}

export type WizardAction =
  | { type: 'chooseSource'; source: ProjectSource }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'editDetails'; patch: Partial<ProjectDetails> };

export type DetailsError = 'nameRequired' | 'websiteInvalid';

export interface DetailsErrors {
  name?: DetailsError;
  website?: DetailsError;
}

export const PROJECT_NAME_MAX_LENGTH = 256;
export const PROJECT_WEBSITE_MAX_LENGTH = 255;
export const PROJECT_DESCRIPTION_MAX_LENGTH = 2000;

/** From scratch is two steps; the proposal path is not built yet. */
export const TOTAL_STEPS = 2;

export const INITIAL_STATE: WizardState = {
  screen: 'source',
  source: null,
  details: {
    name: '',
    description: '',
    website: '',
    location: null,
    coverFile: null,
  },
};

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
    case 'editDetails':
      return { ...state, details: { ...state.details, ...action.patch } };
  }
}

export function stepOf(screen: WizardScreen): number {
  return screen === 'source' ? 1 : 2;
}

export function progressPercent(screen: WizardScreen): number {
  return Math.round((stepOf(screen) / TOTAL_STEPS) * 100);
}

export function getDetailsErrors(details: ProjectDetails): DetailsErrors {
  const errors: DetailsErrors = {};

  if (details.name.trim().length === 0) {
    errors.name = 'nameRequired';
  }

  const website = details.website.trim();

  if (website.length > 0 && !isWebAddress(website)) {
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
    name: details.name.trim(),
    description: description || undefined,
    website: website || undefined,
    location: details.location ?? undefined,
    coverFile: details.coverFile ?? undefined,
  };
}

function isWebAddress(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
