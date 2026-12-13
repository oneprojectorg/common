import { PROCESS_TYPES, type ProcessType } from '@op/common/client';

// Server-safe: the wizard page reads these too.
export const WIZARD_PATH = '/decisions/new';

/** `?start=` value that opens on the type question, past the intro. */
export const SKIP_INTRO_START = 'type';

export const WIZARD_PAST_INTRO_PATH = `${WIZARD_PATH}?start=${SKIP_INTRO_START}`;

/** `?type=` opens the wizard with the process type already picked. */
export const wizardPathForType = (type: ProcessType) =>
  `${WIZARD_PATH}?type=${type}`;

export const parseWizardType = (value: unknown): ProcessType | null =>
  PROCESS_TYPES.find((type) => type === value) ?? null;
