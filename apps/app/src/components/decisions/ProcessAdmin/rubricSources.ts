import {
  type RubricTemplateSchema,
  getCriterionOrder,
} from '../rubricTemplate';

/** The parts of a listed decision that say where its review forms are. */
export interface RubricSourceDecision {
  name: string;
  processInstance: {
    id: string;
    access?: { admin: boolean };
    instanceData: {
      rubricTemplate?: RubricTemplateSchema;
      phases?: {
        phaseId: string;
        name?: string;
        rubricTemplate?: RubricTemplateSchema;
      }[];
    };
  };
}

export interface RubricSource {
  key: string;
  processName: string;
  /** The phase the form belongs to; absent for a process-wide form. */
  phaseName?: string;
  rubric: RubricTemplateSchema;
  fieldCount: number;
}

/**
 * Every review form an admin could copy from another process: each phase that
 * has its own, or the process-wide one when no phase does. Processes the user
 * doesn't manage, and forms with no fields, are left out.
 */
export function getRubricSources(
  decisions: RubricSourceDecision[],
  currentProcessInstanceId: string,
): RubricSource[] {
  return decisions.flatMap((decision) => {
    const { id, access, instanceData } = decision.processInstance;
    if (!access?.admin || id === currentProcessInstanceId) {
      return [];
    }
    const phaseSources = (instanceData.phases ?? []).flatMap((phase) =>
      phase.rubricTemplate
        ? toSource(
            `${id}:${phase.phaseId}`,
            decision.name,
            phase.rubricTemplate,
            phase.name ?? phase.phaseId,
          )
        : [],
    );
    if (phaseSources.length > 0 || !instanceData.rubricTemplate) {
      return phaseSources;
    }
    return toSource(id, decision.name, instanceData.rubricTemplate);
  });
}

function toSource(
  key: string,
  processName: string,
  rubric: RubricTemplateSchema,
  phaseName?: string,
): RubricSource[] {
  const fieldCount = getCriterionOrder(rubric).length;
  return fieldCount > 0
    ? [{ key, processName, phaseName, rubric, fieldCount }]
    : [];
}
