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

  const toInput = ({ kind, name }: NewPhase, sortOrder: number) => ({
    instanceId,
    name,
    sortOrder,
    data: { rules: getPhaseKindRules(kind) },
  });

  return {
    phases: withUnsavedPhases(phases, unsaved),
    unsavedCount: unsaved.length,
    isSaving: createPhase.isPending,
    add: (phase: NewPhase) =>
      isDraft
        ? createPhase.mutate(toInput(phase, getNewPhaseIndex(phases)))
        : setUnsaved((current) => addUnsavedPhase(current, phase)),
    discard: () => setUnsaved([]),
    /** Creates them one at a time, in order, and goes on after the rail unmounts; a failure keeps the rest for another try. */
    save: async (onSaved: () => void) => {
      const firstIndex = getNewPhaseIndex(phases);
      for (const [offset, phase] of unsaved.entries()) {
        try {
          await createPhase.mutateAsync(toInput(phase, firstIndex + offset));
        } catch {
          // useCreatePhase reports the failure.
          return;
        }
        setUnsaved((current) => current.slice(1));
      }
      onSaved();
    },
  };
}
