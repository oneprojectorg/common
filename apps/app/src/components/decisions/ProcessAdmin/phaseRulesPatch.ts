import type { PhaseRules, PhaseRulesPatch } from '@op/api/encoders';
import type { PhaseRulePatch } from '@op/common/client';

/**
 * The draft's rule edits as the server's patch: a rule set to `undefined` goes out as `null`, which removes it.
 * A section the draft left `undefined` is untouched and stays out.
 */
export function toRulesPatch(draft: PhaseRules): PhaseRulesPatch {
  const { defaults, ...proposals }: NonNullable<PhaseRules['proposals']> =
    draft.proposals ?? {};

  return {
    proposals: draft.proposals && {
      ...toRulePatch(proposals),
      ...(defaults && { defaults: toRulePatch(defaults) }),
    },
    voting: draft.voting && toRulePatch(draft.voting),
    comments: draft.comments && toRulePatch(draft.comments),
    advancement: draft.advancement && toRulePatch(draft.advancement),
    reviews: draft.reviews && toRulePatch(draft.reviews),
    results: draft.results && toRulePatch(draft.results),
  };
}

function toRulePatch<Section extends object>(
  section: Section,
): PhaseRulePatch<Section> {
  const patch: PhaseRulePatch<Section> = { ...section };
  for (const key in section) {
    if (Object.hasOwn(section, key) && section[key] === undefined) {
      patch[key] = null;
    }
  }
  return patch;
}
