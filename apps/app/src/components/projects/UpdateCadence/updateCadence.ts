import type { Project } from '@op/api/encoders';
import {
  DEFAULT_PROJECT_UPDATE_CADENCE_MONTHS,
  PROJECT_UPDATE_CADENCE_MONTHS,
  type ProjectUpdateCadenceInput,
} from '@op/common/client';

export type UpdateCadenceMode = 'interval' | 'dates' | 'none';

export type UpdateCadenceMonths =
  (typeof PROJECT_UPDATE_CADENCE_MONTHS)[number];

/**
 * What the cadence picker shows. Each mode keeps its own value, so going back
 * to a mode finds what was there. A date input left empty is `''`.
 */
export interface UpdateCadenceState {
  mode: UpdateCadenceMode;
  months: UpdateCadenceMonths;
  dates: string[];
}

export const DEFAULT_UPDATE_CADENCE_STATE: UpdateCadenceState = {
  mode: 'interval',
  months: DEFAULT_PROJECT_UPDATE_CADENCE_MONTHS,
  dates: [''],
};

/** The picker state of a saved cadence. */
export const getUpdateCadenceState = (
  updateCadence: Project['updateCadence'],
): UpdateCadenceState => {
  if (!updateCadence) {
    return { ...DEFAULT_UPDATE_CADENCE_STATE, mode: 'none' };
  }

  if (updateCadence.kind === 'dates') {
    return {
      ...DEFAULT_UPDATE_CADENCE_STATE,
      mode: 'dates',
      dates: updateCadence.dates.length > 0 ? updateCadence.dates : [''],
    };
  }

  return {
    ...DEFAULT_UPDATE_CADENCE_STATE,
    months: toUpdateCadenceMonths(updateCadence.months),
  };
};

/** The cadence to save. Empty date inputs are left out. */
export const getUpdateCadenceInput = (
  state: UpdateCadenceState,
): ProjectUpdateCadenceInput => {
  switch (state.mode) {
    case 'none':
      return null;
    case 'dates':
      return { kind: 'dates', dates: state.dates.filter(Boolean) };
    case 'interval':
      return { kind: 'interval', months: state.months };
    default:
      state.mode satisfies never;
      return null;
  }
};

export const toUpdateCadenceMonths = (value: number): UpdateCadenceMonths =>
  PROJECT_UPDATE_CADENCE_MONTHS.find((months) => months === value) ??
  DEFAULT_PROJECT_UPDATE_CADENCE_MONTHS;
