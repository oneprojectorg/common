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
    const sources = getRubricSources(
      [
        decision('a', {
          phases: [
            { phaseId: 'collect', name: 'Collect' },
            { phaseId: 'review', name: 'Review', rubricTemplate: rubric },
          ],
        }),
      ],
      'current',
    );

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

  it('falls back to the process-wide form when no phase has one', () => {
    const sources = getRubricSources(
      [
        decision('a', {
          rubricTemplate: rubric,
          phases: [{ phaseId: 'review' }],
        }),
      ],
      'current',
    );

    expect(sources.map(({ key, phaseName }) => ({ key, phaseName }))).toEqual([
      { key: 'a', phaseName: undefined },
    ]);
  });

  it('leaves out the current process, processes the user does not manage and forms with no fields', () => {
    expect(
      getRubricSources(
        [
          decision('current', { rubricTemplate: rubric }),
          decision('a', { rubricTemplate: rubric }, false),
          decision('b', { rubricTemplate: createEmptyRubricTemplate() }),
        ],
        'current',
      ),
    ).toEqual([]);
  });
});
