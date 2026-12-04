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

interface RubricSource {
  key: string;
  processName: string;
  /** The phase the form belongs to; absent for a process-wide form. */
  phaseName?: string;
  rubric: RubricTemplateSchema;
  fieldCount: number;
}

/**
 * Every review form an admin could copy from another process: the process-wide
 * one and each phase's own. Processes the user doesn't manage, and forms with
 * no fields, are left out.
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
    const phaseSources = (instanceData.phases ?? []).flatMap((phase) =>
      phase.rubricTemplate
        ? toSource({
            key: `${id}:${phase.phaseId}`,
            processName: decision.name,
            phaseName: phase.name ?? phase.phaseId,
            rubric: phase.rubricTemplate,
          })
        : [],
    );
    const processSources = instanceData.rubricTemplate
      ? toSource({
          key: id,
          processName: decision.name,
          rubric: instanceData.rubricTemplate,
        })
      : [];
    return [...processSources, ...phaseSources];
  });
}

function toSource(source: Omit<RubricSource, 'fieldCount'>): RubricSource[] {
  const fieldCount = getCriterionOrder(source.rubric).length;
  return fieldCount > 0 ? [{ ...source, fieldCount }] : [];
}
