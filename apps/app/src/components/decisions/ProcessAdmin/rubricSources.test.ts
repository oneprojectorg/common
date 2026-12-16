import { describe, expect, it } from 'vitest';

import {
  type FormJsonSchema,
  addCriterion,
  createEmptyReviewFormSchema,
} from '../reviewFormSchema';
import { type RubricSourceDecision, getRubricSources } from './rubricSources';

const rubric = addCriterion(
  createEmptyReviewFormSchema(),
  'clarity',
  'scored',
  'Clarity',
);

const reviewLinks = (schema: FormJsonSchema) => [
  { type: 'review' as const, formSchemaId: 'rubric-form', schema },
];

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
            {
              phaseId: 'collect',
              name: 'Collect',
              formSchemas: [
                {
                  type: 'proposal',
                  formSchemaId: 'proposal-form',
                  schema: rubric,
                },
              ],
            },
            {
              phaseId: 'review',
              name: 'Review',
              formSchemas: reviewLinks(rubric),
            },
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
            phases: [{ phaseId: 'review', formSchemas: reviewLinks(rubric) }],
          }),
          decision(
            'a',
            {
              phases: [{ phaseId: 'review', formSchemas: reviewLinks(rubric) }],
            },
            false,
          ),
          decision('b', {
            phases: [
              {
                phaseId: 'review',
                formSchemas: reviewLinks(createEmptyReviewFormSchema()),
              },
            ],
          }),
        ],
        currentProcessInstanceId: 'current',
      }),
    ).toEqual([]);
  });
});
