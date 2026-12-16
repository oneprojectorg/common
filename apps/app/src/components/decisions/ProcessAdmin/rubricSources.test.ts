import { describe, expect, it } from 'vitest';

import { addCriterion, createEmptyRubricTemplate } from '../rubricTemplate';
import { type RubricSourceDecision, getRubricSources } from './rubricSources';

const rubric = addCriterion(
  createEmptyRubricTemplate(),
  'clarity',
  'scored',
  'Clarity',
);

const decision = (
  id: string,
  instanceData: RubricSourceDecision['processInstance']['instanceData'],
  admin = true,
): RubricSourceDecision => ({
  name: `Process ${id}`,
  processInstance: { id, access: { admin }, instanceData },
});

describe('getRubricSources', () => {
  it('lists each phase with its own review form', () => {
    const sources = getRubricSources({
      decisions: [
        decision('a', {
          phases: [
            { phaseId: 'collect', name: 'Collect' },
            { phaseId: 'review', name: 'Review', rubricTemplate: rubric },
          ],
        }),
      ],
      currentProcessInstanceId: 'current',
    });

    expect(sources).toEqual([
      {
        key: 'a:review',
        processName: 'Process a',
        phaseName: 'Review',
        rubric,
        fieldCount: 1,
      },
    ]);
  });

  it('leaves out the current process, processes the user does not manage and forms with no fields', () => {
    expect(
      getRubricSources({
        decisions: [
          decision('current', {
            phases: [{ phaseId: 'review', rubricTemplate: rubric }],
          }),
          decision(
            'a',
            { phases: [{ phaseId: 'review', rubricTemplate: rubric }] },
            false,
          ),
          decision('b', {
            phases: [
              {
                phaseId: 'review',
                rubricTemplate: createEmptyRubricTemplate(),
              },
            ],
          }),
        ],
        currentProcessInstanceId: 'current',
      }),
    ).toEqual([]);
  });
});
