import type { PhaseKind } from './schemas/createInstance';
import type { PhaseRules } from './schemas/types';

export type PhaseRulesPreset = PhaseKind | 'develop';

/** The rules each kind of phase starts with, wherever it is created. The kind itself is never stored. */
export const PHASE_KIND_RULES: Record<PhaseRulesPreset, PhaseRules> = {
  submissions: {
    proposals: { submit: true, edit: true },
    voting: { submit: false },
    advancement: { method: 'manual' },
  },
  review: {
    proposals: { submit: false },
    reviews: { submit: true },
    voting: { submit: false },
    advancement: { method: 'manual' },
  },
  develop: {
    proposals: { submit: false, develop: true, edit: true },
    voting: { submit: false },
    advancement: { method: 'manual' },
  },
  voting: {
    proposals: { submit: false },
    voting: { submit: true },
    advancement: { method: 'manual' },
  },
  results: {
    proposals: { submit: false },
    voting: { submit: false },
    advancement: { method: 'manual' },
  },
};
