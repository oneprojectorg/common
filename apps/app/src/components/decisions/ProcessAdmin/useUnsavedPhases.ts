'use client';

import type { DecisionPhase } from '@op/api/encoders';
import { useEffect, useState } from 'react';

import {
  type NewPhase,
  addUnsavedPhase,
  getNewPhaseIndex,
  getPhaseKindRules,
  withUnsavedPhases,
} from './adminPhaseKind';
import { useCreatePhase } from './useCreatePhase';

/** A draft adds phases as they are picked; a launched process holds them until the admin saves the phase list. */
export function useUnsavedPhases({
  slug,
  instanceId,
  phases,
  isDraft,
}: {
  slug: string;
  instanceId: string;
  phases: DecisionPhase[];
  isDraft: boolean;
}) {
  const createPhase = useCreatePhase(slug);
  const [unsaved, setUnsaved] = useState<NewPhase[]>([]);
  const hasUnsaved = unsaved.length > 0;

  useEffect(() => {
    if (!hasUnsaved) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved]);

  const create = (
    { kind, name }: NewPhase,
    sortOrder: number,
    onSuccess?: () => void,
  ) =>
    createPhase.mutate(
      { instanceId, name, sortOrder, data: { rules: getPhaseKindRules(kind) } },
      { onSuccess },
    );

  return {
    phases: withUnsavedPhases(phases, unsaved),
    hasUnsaved,
    isSaving: createPhase.isPending,
    add: (phase: NewPhase) =>
      isDraft
        ? create(phase, getNewPhaseIndex(phases))
        : setUnsaved((current) => addUnsavedPhase(current, phase)),
    discard: () => setUnsaved([]),
    /** Creates them one at a time, in order; a failure keeps the rest for another try. */
    save: (onSaved: () => void) => {
      const firstIndex = getNewPhaseIndex(phases);
      const saveFrom = (offset: number) => {
        const next = unsaved[offset];
        if (!next) {
          onSaved();
          return;
        }
        create(next, firstIndex + offset, () => {
          setUnsaved((current) => current.slice(1));
          saveFrom(offset + 1);
        });
      };
      saveFrom(0);
    },
  };
}
