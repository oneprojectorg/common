import type { PhaseRules, PhaseRulesPatch } from '@op/api/encoders';

type RulePatch<Section> = { [Key in keyof Section]?: Section[Key] | null };

/**
 * The draft's rule edits as the server's patch. A rule the draft set to `undefined` goes out as `null`, which
 * removes it; a section the draft left `undefined` is untouched and stays out. Review policy and scope go
 * together, so a stale saved value of one is never paired with the other admin's.
 */
export function toRulesPatch(
  draft: PhaseRules,
  edited: PhaseRules,
): PhaseRulesPatch {
  const { defaults, ...proposals }: NonNullable<PhaseRules['proposals']> =
    draft.proposals ?? {};
  const reviews = draft.reviews && {
    ...draft.reviews,
    ...(('policy' in draft.reviews || 'scope' in draft.reviews) && {
      policy: edited.reviews?.policy,
      scope: edited.reviews?.scope,
    }),
  };

  return {
    proposals: draft.proposals && {
      ...toRulePatch(proposals),
      ...(defaults && { defaults: toRulePatch(defaults) }),
    },
    voting: draft.voting && toRulePatch(draft.voting),
    comments: draft.comments && toRulePatch(draft.comments),
    advancement: draft.advancement && toRulePatch(draft.advancement),
    reviews: reviews && toRulePatch(reviews),
    results: draft.results && toRulePatch(draft.results),
  };
}

function toRulePatch<Section extends object>(
  section: Section,
): RulePatch<Section> {
  const patch: RulePatch<Section> = { ...section };
  for (const key in section) {
    if (Object.hasOwn(section, key) && section[key] === undefined) {
      patch[key] = null;
    }
  }
  return patch;
}
