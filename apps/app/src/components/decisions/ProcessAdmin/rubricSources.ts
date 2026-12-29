import type { InstancePhaseData } from '@op/api/encoders';
import { getPhaseFormSchema } from '@op/common/client';

import { type FormJsonSchema, getCriterionOrder } from '../reviewFormSchema';

/** The parts of a listed decision that say where its review forms are. */
export interface RubricSourceDecision {
  name: string;
  processInstance: {
    id: string;
    access?: { admin: boolean };
    instanceData: {
      phases?: Pick<InstancePhaseData, 'phaseId' | 'name' | 'formSchemas'>[];
    };
  };
}

interface RubricSource {
  key: string;
  processName: string;
  phaseName: string;
  rubric: FormJsonSchema;
  fieldCount: number;
}

/**
 * Every phase review form an admin could copy from another process. Processes
 * the user doesn't manage, and forms with no fields, are left out.
 */
export function getRubricSources({
  decisions,
  currentProcessInstanceId,
}: {
  decisions: RubricSourceDecision[];
  currentProcessInstanceId: string;
}): RubricSource[] {
  return decisions.flatMap((decision) => {
    const { id, access, instanceData } = decision.processInstance;
    if (!access?.admin || id === currentProcessInstanceId) {
      return [];
    }
    const phases = instanceData.phases ?? [];
    return phases.flatMap((phase) => {
      const rubric = getPhaseFormSchema({
        phases,
        phaseId: phase.phaseId,
        type: 'review',
      });
      return rubric
        ? toSource({
            key: `${id}:${phase.phaseId}`,
            processName: decision.name,
            phaseName: phase.name ?? phase.phaseId,
            rubric,
          })
        : [];
    });
  });
}

function toSource(source: Omit<RubricSource, 'fieldCount'>): RubricSource[] {
  const fieldCount = getCriterionOrder(source.rubric).length;
  return fieldCount > 0 ? [{ ...source, fieldCount }] : [];
}
