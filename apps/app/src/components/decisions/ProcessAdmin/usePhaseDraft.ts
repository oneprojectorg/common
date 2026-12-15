'use client';

import { trpc } from '@op/api/client';
import type {
  DecisionPhase,
  PhaseRules,
  PhaseRulesPatch,
} from '@op/api/encoders';
import type {
  PhaseRulesSectionPatch,
  ProposalTemplateSchema,
} from '@op/common/client';
import { useEffect } from 'react';
import { create } from 'zustand';

import {
  type RubricTemplateSchema,
  type RubricUpdate,
  createEmptyRubricTemplate,
} from '../rubricTemplate';
import { toPhaseRubricInput } from './phaseRubric';
import { useSavePhase } from './useSavePhase';
import { withoutMethodRules } from './votingMethod';

export interface PhaseWindow {
  startDate?: string;
  endDate?: string;
}

interface PhaseFields {
  name: string;
  window: PhaseWindow;
  rules: PhaseRules;
  /** The form participants fill in: the phase's form row, else the template the server falls back to. */
  form: ProposalTemplateSchema | undefined;
  /** The phase's review form, else the rubric the server falls back to, else an empty one. */
  rubric: RubricTemplateSchema;
  /** Only a saved phase is invite only: the flag and the invitees live on its row. */
  inviteOnly: boolean;
}

type PhaseField = keyof PhaseFields;

/** `rules` holds only the edited rules, laid over the latest saved ones, so a rule saved elsewhere still shows. */
type PhaseDraft = Partial<PhaseFields>;

const PHASE_FIELDS: PhaseField[] = [
  'name',
  'window',
  'rules',
  'form',
  'rubric',
  'inviteOnly',
];

const NO_DRAFT: PhaseDraft = {};

/**
 * Unsaved drafts, and what an in-flight save sent, by decision and phase. Both outlive leaving the page
 * (browser Back included) until a reload, so a page opened again mid-save still knows the save is running.
 */
export const usePhaseDraftStore = create<{
  drafts: Record<string, PhaseDraft>;
  sent: Record<string, PhaseDraft>;
  storeDraft: (key: string, draft: PhaseDraft) => void;
  storeSent: (key: string, sent: PhaseDraft | null) => void;
}>()((set) => ({
  drafts: {},
  sent: {},
  storeDraft: (key, draft) =>
    set((state) => ({
      drafts: withEntry(
        state.drafts,
        key,
        Object.keys(draft).length > 0 ? draft : null,
      ),
    })),
  storeSent: (key, sent) =>
    set((state) => ({ sent: withEntry(state.sent, key, sent) })),
}));

export function usePhaseDraft({
  slug,
  processInstanceId,
  phase,
  canEdit,
  isVotingUnderWay = false,
}: {
  slug: string;
  processInstanceId: string;
  phase: DecisionPhase;
  canEdit: boolean;
  isVotingUnderWay?: boolean;
}) {
  const savePhase = useSavePhase(slug);
  const utils = trpc.useUtils();
  const formInput = {
    processInstanceId,
    phaseId: phase.phaseId,
    type: 'proposal' as const,
  };
  const rubricInput = { ...formInput, type: 'review' as const };
  const [[forms, rubrics]] = trpc.useSuspenseQueries((t) => [
    t.decision.getPhaseFormSchemas(formInput),
    t.decision.getPhaseFormSchemas(rubricInput),
  ]);
  const savedForm = forms.formSchemas[0];
  const savedRubric = rubrics.formSchemas[0];
  const key = `${slug}:${phase.id ?? phase.phaseId}`;
  const stored = usePhaseDraftStore((state) => state.drafts[key]) ?? NO_DRAFT;
  const sent = usePhaseDraftStore((state) => state.sent[key]) ?? null;
  const { storeDraft, storeSent } = usePhaseDraftStore.getState();
  const isSaving = sent !== null;
  const updateDraft = (update: (current: PhaseDraft) => PhaseDraft) =>
    storeDraft(
      key,
      update(usePhaseDraftStore.getState().drafts[key] ?? NO_DRAFT),
    );
  const saved = getPhaseFields({
    phase,
    form: savedForm?.schema,
    rubric: savedRubric?.schema,
  });
  const storedValues = applyDraft(saved, stored);

  // A field or rule the server already holds, or one hidden by a lock, would later mask an edit made elsewhere.
  // Mid-save the cache still holds the old values, so one set back to them is still an edit.
  let draft = canEdit
    ? pruneDraft(
        stored,
        (field) => !isSaving && isSameValue(storedValues[field], saved[field]),
      )
    : NO_DRAFT;
  if (draft.rules && !isSaving) {
    const rules = dropMatchingRules(draft.rules, saved.rules, isSavedRule);
    if (rules !== draft.rules) {
      draft = { ...draft, rules };
    }
  }
  // Unsaved method edits from before voting started would otherwise go out with the next save.
  if (isVotingUnderWay && draft.rules?.voting && !isSaving) {
    const voting = withoutMethodRules(draft.rules.voting);
    if (voting !== draft.rules.voting) {
      draft = { ...draft, rules: { ...draft.rules, voting } };
    }
  }
  useEffect(() => {
    if (draft !== stored) {
      storeDraft(key, draft);
    }
  }, [draft, stored, storeDraft, key]);

  const edited = draft === stored ? storedValues : applyDraft(saved, draft);
  const dirtyFields = PHASE_FIELDS.filter(
    (field) => field in draft && !isSameValue(edited[field], saved[field]),
  );
  const isDirty = dirtyFields.length > 0;
  // A field in a pending save is unsent if it differs from what was sent, even when it matches the old saved value.
  const hasUnsentChanges = PHASE_FIELDS.some((field) =>
    sent && field in sent
      ? field in draft &&
        !isSameValue(draft[field], sent[field], { exact: true })
      : dirtyFields.includes(field),
  );

  const save = ({ onSaved }: { onSaved?: () => void } = {}) => {
    const rowId = phase.id;
    if (!rowId || !isDirty || isSaving) {
      return;
    }
    // Outside a save the render prune leaves only dirty fields, so the draft is what is sent.
    const sentDraft = draft;
    const rulesPatch = sentDraft.rules && toRulesPatch(sentDraft.rules);
    // Spent even if an edit elsewhere has since replaced them on the server.
    const spend = (current: PhaseDraft): PhaseDraft => {
      const spent = pruneDraft(
        current,
        (field) =>
          field in sentDraft &&
          isSameValue(current[field], sentDraft[field], { exact: true }),
      );
      if (!spent.rules || !sentDraft.rules) {
        return spent;
      }
      // Rules edited during the save keep the field; the sent ones among them are spent too.
      return {
        ...spent,
        rules: dropMatchingRules(spent.rules, sentDraft.rules, isSentRule),
      };
    };
    const sentForm = 'form' in sentDraft ? edited.form : undefined;
    const isRubricSent = 'rubric' in sentDraft;
    // Without an id the server creates the phase's form row; with one it edits that row.
    const formSchemas = [
      ...(sentForm
        ? [
            {
              type: 'proposal' as const,
              ...(savedForm?.id && { id: savedForm.id }),
              schema: sentForm,
            },
          ]
        : []),
      ...(isRubricSent
        ? [
            toPhaseRubricInput({
              rubric: edited.rubric,
              formSchemaId: savedRubric?.id,
            }),
          ]
        : []),
    ];
    const data = {
      ...('window' in sentDraft && edited.window),
      ...(rulesPatch && { rulesPatch }),
      ...('inviteOnly' in sentDraft && { inviteOnly: edited.inviteOnly }),
      ...(formSchemas.length > 0 && { formSchemas }),
    };
    storeSent(key, sentDraft);
    savePhase
      .mutateAsync({
        phaseId: rowId,
        ...('name' in sentDraft && { name: edited.name }),
        ...(Object.keys(data).length > 0 && { data }),
      })
      .then(
        // Unlike mutate's callbacks, this runs after the page has closed too.
        async () => {
          // The save does not return a new form row's id: the save stays pending until it is loaded,
          // so the next save edits that row instead of creating a second one. Loaded even when the
          // page has closed, so the form shown on return is not the cached one without the id.
          await Promise.all([
            sentForm &&
              utils.decision.getPhaseFormSchemas.invalidate(formInput, {
                refetchType: 'all',
              }),
            isRubricSent &&
              utils.decision.getPhaseFormSchemas.invalidate(rubricInput, {
                refetchType: 'all',
              }),
          ]);
          updateDraft(spend);
          onSaved?.();
        },
        // useSavePhase reports the failure; the draft stays for a retry.
        () => undefined,
      )
      .finally(() => storeSent(key, null));
  };

  return {
    values: edited,
    savedRules: saved.rules,
    savedRubric: saved.rubric,
    savedForm: saved.form,
    setName: (name: string) => updateDraft((current) => ({ ...current, name })),
    setWindow: (window: PhaseWindow) =>
      updateDraft((current) => ({ ...current, window })),
    setForm: (form: ProposalTemplateSchema) =>
      updateDraft((current) => ({ ...current, form })),
    editRules: (patch: PhaseRules) =>
      updateDraft((current) => ({
        ...current,
        rules: current.rules ? mergeRules(current.rules, patch) : patch,
      })),
    editRubric: (update: RubricUpdate) =>
      updateDraft((current) => ({
        ...current,
        rubric: update(current.rubric ?? saved.rubric),
      })),
    setInviteOnly: (inviteOnly: boolean) => {
      if (phase.id !== null) {
        updateDraft((current) => ({ ...current, inviteOnly }));
      }
    },
    discard: () => storeDraft(key, {}),
    dirtyFields,
    isDirty,
    isRubricDirty: dirtyFields.includes('rubric'),
    hasUnsentChanges,
    isSaving,
    save,
  };
}

function withEntry<Value>(
  entries: Record<string, Value>,
  key: string,
  value: Value | null,
): Record<string, Value> {
  const next = { ...entries };
  if (value === null) {
    delete next[key];
  } else {
    next[key] = value;
  }
  return next;
}

function getPhaseFields({
  phase,
  form,
  rubric,
}: {
  phase: DecisionPhase;
  form: ProposalTemplateSchema | undefined;
  rubric: RubricTemplateSchema | undefined;
}): PhaseFields {
  return {
    name: phase.name ?? '',
    window: { startDate: phase.startDate, endDate: phase.endDate },
    rules: phase.rules ?? {},
    form,
    rubric: rubric ?? createEmptyRubricTemplate(),
    inviteOnly: phase.id !== null && phase.inviteOnly !== false,
  };
}

function applyDraft(saved: PhaseFields, draft: PhaseDraft): PhaseFields {
  return {
    name: draft.name ?? saved.name,
    window: draft.window ?? saved.window,
    rules: draft.rules ? mergeRules(saved.rules, draft.rules) : saved.rules,
    form: draft.form ?? saved.form,
    rubric: draft.rubric ?? saved.rubric,
    inviteOnly: draft.inviteOnly ?? saved.inviteOnly,
  };
}

/** A key set to `undefined` in the patch removes the rule. */
function mergeRules(base: PhaseRules, patch: PhaseRules): PhaseRules {
  return {
    ...base,
    ...patch,
    proposals: mergeSection(
      base.proposals,
      patch.proposals && {
        ...patch.proposals,
        defaults: mergeSection(
          base.proposals?.defaults,
          patch.proposals.defaults,
        ),
      },
    ),
    voting: mergeSection(base.voting, patch.voting),
    comments: mergeSection(base.comments, patch.comments),
    advancement: mergeSection(base.advancement, patch.advancement),
    reviews: mergeSection(base.reviews, patch.reviews),
    results: mergeSection(base.results, patch.results),
  };
}

function mergeSection<Section extends object>(
  base: Section | undefined,
  patch: Section | undefined,
): Section | undefined {
  return patch ? { ...base, ...patch } : base;
}

function toRulesPatch(draft: PhaseRules): PhaseRulesPatch {
  const { defaults, ...proposals }: NonNullable<PhaseRules['proposals']> =
    draft.proposals ?? {};
  return {
    proposals: draft.proposals && {
      ...toSectionPatch(proposals),
      ...(defaults && { defaults: toSectionPatch(defaults) }),
    },
    voting: draft.voting && toSectionPatch(draft.voting),
    comments: draft.comments && toSectionPatch(draft.comments),
    advancement: draft.advancement && toSectionPatch(draft.advancement),
    reviews: draft.reviews && toSectionPatch(draft.reviews),
    results: draft.results && toSectionPatch(draft.results),
  };
}

function toSectionPatch<Section extends object>(
  section: Section,
): PhaseRulesSectionPatch<Section> {
  const patch: PhaseRulesSectionPatch<Section> = { ...section };
  for (const key in section) {
    if (section[key] === undefined) {
      patch[key] = null;
    }
  }
  return patch;
}

type RuleMatch = (
  value: unknown,
  against: object | undefined,
  key: string,
) => boolean;

/** Policy and scope pick one review allocation together, so one is never paired with another value of the other. */
const REVIEW_ALLOCATION = ['policy', 'scope'];

const isSavedRule: RuleMatch = (value, saved, key) =>
  isSameValue(value, isRecord(saved) ? saved[key] : undefined);

const isSentRule: RuleMatch = (value, sent, key) =>
  isRecord(sent) &&
  Object.hasOwn(sent, key) &&
  isSameValue(value, sent[key], { exact: true });

/** Returns the same rules when nothing drops. */
function dropMatchingRules(
  rules: PhaseRules,
  against: PhaseRules,
  isMatch: RuleMatch,
): PhaseRules {
  const { defaults, ...rest }: NonNullable<PhaseRules['proposals']> =
    rules.proposals ?? {};
  const keptDefaults = dropMatchingKeys(
    defaults,
    against.proposals?.defaults,
    isMatch,
  );
  const keptRest = dropMatchingKeys(rest, against.proposals, isMatch);
  const keptProposals = {
    ...keptRest,
    ...(keptDefaults && { defaults: keptDefaults }),
  };
  const next: PhaseRules = {
    proposals:
      keptDefaults === defaults && keptRest === rest
        ? rules.proposals
        : Object.keys(keptProposals).length > 0
          ? keptProposals
          : undefined,
    voting: dropMatchingKeys(rules.voting, against.voting, isMatch),
    comments: dropMatchingKeys(rules.comments, against.comments, isMatch),
    advancement: dropMatchingKeys(
      rules.advancement,
      against.advancement,
      isMatch,
    ),
    reviews: dropMatchingKeys(
      rules.reviews,
      against.reviews,
      isMatch,
      REVIEW_ALLOCATION,
    ),
    results: dropMatchingKeys(rules.results, against.results, isMatch),
  };
  const isUnchanged =
    next.proposals === rules.proposals &&
    next.voting === rules.voting &&
    next.comments === rules.comments &&
    next.advancement === rules.advancement &&
    next.reviews === rules.reviews &&
    next.results === rules.results;
  return isUnchanged ? rules : next;
}

/** Keys of `group` drop only together. Returns the same section when nothing drops. */
function dropMatchingKeys<Section extends object>(
  section: Section | undefined,
  against: object | undefined,
  isMatch: RuleMatch,
  group: string[] = [],
): Section | undefined {
  if (!section) {
    return section;
  }
  const matched = Object.entries(section)
    .filter(([key, value]) => isMatch(value, against, key))
    .map(([key]) => key);
  const isGroupMatched = group.every(
    (key) => !Object.hasOwn(section, key) || matched.includes(key),
  );
  const dropped = matched.filter(
    (key) => isGroupMatched || !group.includes(key),
  );
  if (dropped.length === 0) {
    return section;
  }
  const kept = { ...section };
  for (const key of dropped) {
    Reflect.deleteProperty(kept, key);
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** Returns the same draft when nothing drops, so a render can prune without looping. */
function pruneDraft(
  draft: PhaseDraft,
  shouldDrop: (field: PhaseField) => boolean,
): PhaseDraft {
  const dropped = PHASE_FIELDS.filter(
    (field) => field in draft && shouldDrop(field),
  );
  if (dropped.length === 0) {
    return draft;
  }
  const kept = { ...draft };
  for (const field of dropped) {
    delete kept[field];
  }
  return kept;
}

/**
 * JSON equality where a missing key, `undefined` and an empty object all mean "not set", as the server reads them.
 * `exact` compares drafts instead: there a rule set to `undefined` removes it, so it differs from a rule left out.
 */
function isSameValue(
  a: unknown,
  b: unknown,
  { exact = false }: { exact?: boolean } = {},
): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => isSameValue(item, b[index], { exact }))
    );
  }
  const left = !exact && a === undefined ? {} : a;
  const right = !exact && b === undefined ? {} : b;
  if (!isRecord(left) || !isRecord(right)) {
    return false;
  }
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every(
    (key) =>
      (!exact || (key in left && key in right)) &&
      isSameValue(left[key], right[key], { exact }),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
