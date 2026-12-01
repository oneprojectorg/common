'use client';

import type { DecisionPhase, PhaseRules } from '@op/api/encoders';
import { useEffect, useState } from 'react';
import { create } from 'zustand';

import { useSavePhase } from './useSavePhase';

export interface PhaseWindow {
  startDate?: string;
  endDate?: string;
}

interface PhaseFields {
  name: string;
  window: PhaseWindow;
  rules: PhaseRules;
}

type PhaseField = keyof PhaseFields;

/** `rules` holds only the edited rules, laid over the latest saved ones, so a rule saved elsewhere still shows. */
type PhaseDraft = Partial<PhaseFields>;

const PHASE_FIELDS: PhaseField[] = ['name', 'window', 'rules'];

/** Unsaved drafts by decision and phase, so an edit outlives leaving the page (browser Back included) until a reload. */
export const usePhaseDraftStore = create<{
  drafts: Record<string, PhaseDraft>;
  storeDraft: (key: string, draft: PhaseDraft) => void;
}>()((set) => ({
  drafts: {},
  storeDraft: (key, draft) =>
    set((state) => {
      const drafts = { ...state.drafts };
      if (Object.keys(draft).length > 0) {
        drafts[key] = draft;
      } else {
        delete drafts[key];
      }
      return { drafts };
    }),
}));

export function usePhaseDraft({
  slug,
  phase,
  canEdit,
}: {
  slug: string;
  phase: DecisionPhase;
  canEdit: boolean;
}) {
  const savePhase = useSavePhase(slug);
  const key = `${slug}:${phase.id ?? phase.phaseId}`;
  const storeDraft = usePhaseDraftStore((state) => state.storeDraft);
  const [draft, setDraft] = useState<PhaseDraft>(
    () => usePhaseDraftStore.getState().drafts[key] ?? {},
  );
  useEffect(() => storeDraft(key, draft), [storeDraft, key, draft]);
  const [sent, setSent] = useState<PhaseDraft | null>(null);
  const saved = getPhaseFields(phase);
  const edited = applyDraft(saved, draft);
  const isSaved = (field: PhaseField) =>
    isSameValue(edited[field], saved[field]);

  // A field or rule the server already holds, or one hidden by a lock, would later mask an edit made elsewhere.
  // Mid-save the cache still holds the old values, so one set back to them is still an edit.
  let pruned = pruneDraft(
    draft,
    (field) => !canEdit || (isSaved(field) && !savePhase.isPending),
  );
  if (pruned.rules && !savePhase.isPending) {
    const rules = dropSavedRules(pruned.rules, saved.rules);
    if (!isSameValue(rules, pruned.rules)) {
      pruned = { ...pruned, rules };
    }
  }
  if (pruned !== draft) {
    setDraft(pruned);
  }

  const dirtyFields = PHASE_FIELDS.filter(
    (field) => field in draft && !isSaved(field),
  );
  const isDirty = dirtyFields.length > 0;
  // A field in a pending save is unsent if it differs from what was sent, even when it matches the old saved value.
  const hasUnsentChanges = PHASE_FIELDS.some((field) =>
    sent && field in sent
      ? field in draft && !isSameValue(draft[field], sent[field])
      : dirtyFields.includes(field),
  );

  const save = () => {
    const rowId = phase.id;
    if (!rowId || !isDirty) {
      return;
    }
    const dirty = new Set(dirtyFields);
    const sentDraft = pruneDraft(draft, (field) => !dirty.has(field));
    const sentRules = edited.rules;
    // Spent even if an edit elsewhere has since replaced them on the server.
    const spend = (current: PhaseDraft): PhaseDraft => {
      const spent = pruneDraft(
        current,
        (field) =>
          field in sentDraft && isSameValue(current[field], sentDraft[field]),
      );
      if (!spent.rules || !dirty.has('rules')) {
        return spent;
      }
      // Rules edited during the save keep the field; the sent ones among them are spent too.
      return { ...spent, rules: dropSavedRules(spent.rules, sentRules) };
    };
    setSent(sentDraft);
    savePhase
      .mutateAsync({
        phaseId: rowId,
        ...(dirty.has('name') && { name: edited.name }),
        ...((dirty.has('window') || dirty.has('rules')) && {
          data: {
            ...(dirty.has('window') && edited.window),
            ...(dirty.has('rules') && { rules: edited.rules }),
          },
        }),
      })
      .then(
        // Unlike mutate's callbacks, this runs after the page has closed, so the stored draft is spent too.
        () => {
          const stored = usePhaseDraftStore.getState().drafts[key];
          if (stored) {
            storeDraft(key, spend(stored));
          }
          setDraft(spend);
        },
        // useSavePhase reports the failure; the draft stays for a retry.
        () => undefined,
      )
      .finally(() => setSent(null));
  };

  return {
    values: edited,
    setName: (name: string) => setDraft((current) => ({ ...current, name })),
    setWindow: (window: PhaseWindow) =>
      setDraft((current) => ({ ...current, window })),
    editRules: (patch: PhaseRules) =>
      setDraft((current) => ({
        ...current,
        rules: current.rules ? mergeRules(current.rules, patch) : patch,
      })),
    discard: () => {
      storeDraft(key, {});
      setDraft({});
    },
    isDirty,
    hasUnsentChanges,
    isSaving: savePhase.isPending,
    save,
  };
}

function getPhaseFields(phase: DecisionPhase): PhaseFields {
  return {
    name: phase.name ?? '',
    window: { startDate: phase.startDate, endDate: phase.endDate },
    rules: phase.rules ?? {},
  };
}

function applyDraft(saved: PhaseFields, draft: PhaseDraft): PhaseFields {
  return {
    name: draft.name ?? saved.name,
    window: draft.window ?? saved.window,
    rules: draft.rules ? mergeRules(saved.rules, draft.rules) : saved.rules,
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
  };
}

function mergeSection<Section extends object>(
  base: Section | undefined,
  patch: Section | undefined,
): Section | undefined {
  return patch ? { ...base, ...patch } : base;
}

/** Drops each edited rule already equal to the saved one, so it cannot mask a later change to that rule made elsewhere. */
function dropSavedRules(patch: PhaseRules, saved: PhaseRules): PhaseRules {
  const defaults = dropSavedKeys(
    patch.proposals?.defaults,
    saved.proposals?.defaults,
  );
  return {
    proposals: dropSavedKeys(
      patch.proposals && { ...patch.proposals, defaults },
      saved.proposals,
    ),
    voting: dropSavedKeys(patch.voting, saved.voting),
    comments: dropSavedKeys(patch.comments, saved.comments),
    advancement: dropSavedKeys(patch.advancement, saved.advancement),
    reviews: dropSavedKeys(patch.reviews, saved.reviews),
  };
}

function dropSavedKeys<Section extends object>(
  patch: Section | undefined,
  saved: Section | undefined,
): Section | undefined {
  if (!patch) {
    return undefined;
  }
  const kept = { ...patch };
  for (const [key, value] of Object.entries(kept)) {
    if (isSameValue(value, isRecord(saved) ? saved[key] : undefined)) {
      Reflect.deleteProperty(kept, key);
    }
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

/** JSON equality where a missing key, `undefined` and an empty object all mean "not set". */
function isSameValue(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => isSameValue(item, b[index]))
    );
  }
  const left = a === undefined ? {} : a;
  const right = b === undefined ? {} : b;
  if (!isRecord(left) || !isRecord(right)) {
    return false;
  }
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => isSameValue(left[key], right[key]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
