import { type LocationData, createProjectInputSchema } from '@op/common/client';

export interface CreateProjectValues {
  stewardProfileIds: string[];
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
  /** The profile id of the organization that will steward the project. */
  stewardProfileId: string;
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
}

export type WizardAction =
  | { type: 'chooseSource'; source: ProjectSource }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'editDetails'; patch: Partial<ProjectDetails> };

export interface DetailsErrors {
  website?: 'websiteInvalid';
}

/** From scratch is two steps; the proposal path is not built yet. */
export const TOTAL_STEPS = 2;

export function getInitialState({
  stewardProfileId,
}: {
  stewardProfileId: string;
}): WizardState {
  return {
    screen: 'source',
    source: null,
    details: {
      stewardProfileId,
      name: '',
      description: '',
      website: '',
      location: null,
      cover: null,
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
    stewardProfileIds: [details.stewardProfileId],
    name: details.name.trim(),
    description: description || undefined,
    website: website || undefined,
    location: details.location ?? undefined,
    coverFile: details.cover?.file,
  };
}
