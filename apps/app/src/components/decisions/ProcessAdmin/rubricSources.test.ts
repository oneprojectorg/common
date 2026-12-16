import { describe, expect, it } from 'vitest';

import { addCriterion, createEmptyReviewFormSchema } from '../reviewFormSchema';
import { type RubricSourceDecision, getRubricSources } from './rubricSources';

const rubric = addCriterion(
  createEmptyReviewFormSchema(),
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
            { phaseId: 'review', name: 'Review', reviewFormSchema: rubric },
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
            phases: [{ phaseId: 'review', reviewFormSchema: rubric }],
          }),
          decision(
            'a',
            { phases: [{ phaseId: 'review', reviewFormSchema: rubric }] },
            false,
          ),
          decision('b', {
            phases: [
              {
                phaseId: 'review',
                reviewFormSchema: createEmptyReviewFormSchema(),
              },
            ],
          }),
        ],
        currentProcessInstanceId: 'current',
      }),
    ).toEqual([]);
  });
});
