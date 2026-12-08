import { isDeepStrictEqual } from 'node:util';

import { ValidationError } from '../../../utils';
import type { PhaseRulesPatch } from '../schemas/types';

type MergedKeys = { [key: string]: MergedKeys };

/** The objects merged key by key; any other value is set or removed whole. */
const MERGED_KEYS: MergedKeys = {
  proposals: { defaults: {} },
  voting: {},
  comments: {},
  advancement: {},
  reviews: {},
  results: {},
};

/**
 * Lays a rules patch over the stored rules. Returns `undefined` when the
 * patch changes nothing, so an empty patch writes no rules.
 */
export const applyPhaseRulesPatch = (
  stored: unknown,
  patch: PhaseRulesPatch,
): Record<string, unknown> | undefined => {
  const rules = patchRecord(stored, patch, MERGED_KEYS);

  const { advancement } = rules;
  if (isRecord(advancement) && advancement.method === undefined) {
    throw new ValidationError('Advancement rules need a method', {
      rulesPatch: 'Send advancement.method with the advancement rules',
    });
  }

  return isDeepStrictEqual(rules, isRecord(stored) ? stored : {})
    ? undefined
    : rules;
};

const patchRecord = (
  stored: unknown,
  patch: object,
  mergedKeys: MergedKeys,
): Record<string, unknown> => {
  const next = isRecord(stored) ? { ...stored } : {};

  for (const [key, value] of Object.entries(patch)) {
    const nested = Object.hasOwn(mergedKeys, key) ? mergedKeys[key] : undefined;
    const merged: unknown =
      nested && isRecord(value) ? patchRecord(next[key], value, nested) : value;

    if (merged === undefined) {
      continue;
    }
    if (merged === null) {
      delete next[key];
    } else if (nested && isEmptyRecord(merged)) {
      // Only a removal empties a section; any other stored value stays as it is.
      if (isRecord(next[key]) && !isEmptyRecord(next[key])) {
        delete next[key];
      }
    } else {
      next[key] = merged;
    }
  }

  return next;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isEmptyRecord = (value: unknown): boolean =>
  isRecord(value) && Object.keys(value).length === 0;
