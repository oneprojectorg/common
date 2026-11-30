'use client';

import type { DecisionPhase } from '@op/api/encoders';
import { useState } from 'react';

import { useSavePhase } from './useSavePhase';

export interface PhaseFields {
  name: string;
  startDate: string | undefined;
  endDate: string | undefined;
  rules: DecisionPhase['rules'];
}

type PhaseDraft = Partial<PhaseFields>;

type PhaseField = keyof PhaseFields;

const PHASE_FIELDS: PhaseField[] = ['name', 'startDate', 'endDate', 'rules'];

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
  const [draft, setDraft] = useState<PhaseDraft>({});
  const saved = getPhaseFields(phase);

  // A field the server already holds, or one hidden by a lock, would later mask an edit made elsewhere.
  const pruned = pruneDraft(
    draft,
    (field) =>
      !canEdit ||
      (isSameValue(draft[field], saved[field]) && !savePhase.isPending),
  );
  if (pruned !== draft) {
    setDraft(pruned);
  }

  const changes = canEdit
    ? pruneDraft(draft, (field) => isSameValue(draft[field], saved[field]))
    : {};
  const values: PhaseFields = { ...saved, ...changes };
  const isDirty = Object.keys(changes).length > 0;

  const setField = <Field extends PhaseField>(
    field: Field,
    value: PhaseFields[Field],
  ) => setDraft((current) => ({ ...current, [field]: value }));

  const save = () => {
    const rowId = phase.id;
    if (!rowId || !isDirty) {
      return;
    }
    const { name, ...data } = changes;
    savePhase.mutate(
      {
        phaseId: rowId,
        ...(name !== undefined && { name }),
        ...(Object.keys(data).length > 0 && { data }),
      },
      {
        // Spent even if an edit elsewhere has since replaced them on the server.
        onSuccess: () =>
          setDraft((current) =>
            pruneDraft(
              current,
              (field) =>
                field in changes && isSameValue(current[field], changes[field]),
            ),
          ),
      },
    );
  };

  return {
    values,
    setField,
    isDirty,
    isSaving: savePhase.isPending,
    save,
  };
}

function getPhaseFields(phase: DecisionPhase): PhaseFields {
  return {
    name: phase.name ?? '',
    startDate: phase.startDate,
    endDate: phase.endDate,
    rules: phase.rules,
  };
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
  if (!isRecord(a) || !isRecord(b)) {
    return false;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => isSameValue(a[key], b[key]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
