import { type FormJsonSchema, getCriterionOrder } from '../reviewFormSchema';

/** The parts of a listed decision that say where its review forms are. */
export interface RubricSourceDecision {
  name: string;
  processInstance: {
    id: string;
    access?: { admin: boolean };
    instanceData: {
      phases?: {
        phaseId: string;
        name?: string;
        reviewFormSchema?: FormJsonSchema;
      }[];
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
    return (instanceData.phases ?? []).flatMap((phase) =>
      phase.reviewFormSchema
        ? toSource({
            key: `${id}:${phase.phaseId}`,
            processName: decision.name,
            phaseName: phase.name ?? phase.phaseId,
            rubric: phase.reviewFormSchema,
          })
        : [],
    );
  });
}

function toSource(source: Omit<RubricSource, 'fieldCount'>): RubricSource[] {
  const fieldCount = getCriterionOrder(source.rubric).length;
  return fieldCount > 0 ? [{ ...source, fieldCount }] : [];
}
