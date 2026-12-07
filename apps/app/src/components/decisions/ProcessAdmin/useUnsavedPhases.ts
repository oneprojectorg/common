'use client';

import type { DecisionPhase } from '@op/api/encoders';
import { toast } from '@op/sense/Toast';
import { useEffect, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  type NewPhase,
  addUnsavedPhase,
  getNewPhaseIndex,
  getPhaseKindRules,
  withUnsavedPhases,
} from './adminPhaseKind';
import { useCreatePhase } from './useCreatePhase';

export function useUnsavedPhases({
  slug,
  instanceId,
  phases,
}: {
  slug: string;
  instanceId: string;
  phases: DecisionPhase[];
}) {
  const t = useTranslations('decisions.processAdmin');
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
    create: async (phase: NewPhase) => {
      try {
        await createPhase.mutateAsync(toInput(phase, getNewPhaseIndex(phases)));
      } catch {
        // useCreatePhase reports the failure.
        return;
      }
      toast.success(t('phaseAdded'));
    },
    stage: (phase: NewPhase) =>
      setUnsaved((current) => addUnsavedPhase(current, phase)),
    discard: () => setUnsaved([]),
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
      toast.success(t('phasesSaved', { count: unsaved.length }));
      onSaved();
    },
  };
}
