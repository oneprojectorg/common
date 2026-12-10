import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createInstanceInputSchema,
  phaseDataInputEncoder,
  updatePhaseDataInputEncoder,
} from './decision';

describe('createInstanceInputSchema', () => {
  it('renames legacy phase fields and leaves the current ones alone', () => {
    const parsed = createInstanceInputSchema.parse({
      processId: '00000000-0000-4000-8000-000000000000',
      name: 'Legacy phases',
      instanceData: {
        phases: [
          {
            stateId: 'submission',
            plannedStartDate: '2026-01-01',
            plannedEndDate: '2026-01-31',
          },
          { phaseId: 'review', startDate: '2026-02-01', endDate: '2026-02-28' },
        ],
      },
    });

    expect(parsed.instanceData.phases).toMatchObject([
      { phaseId: 'submission', startDate: '2026-01-01', endDate: '2026-01-31' },
      { phaseId: 'review', startDate: '2026-02-01', endDate: '2026-02-28' },
    ]);
  });

  it('rejects a phase that is not an object', () => {
    expect(
      createInstanceInputSchema.safeParse({
        processId: '00000000-0000-4000-8000-000000000000',
        name: 'Bad phases',
        instanceData: { phases: ['submission'] },
      }).success,
    ).toBe(false);
  });
});

describe('phaseDataInputEncoder', () => {
  it('takes a results display from the known set only', () => {
    const withDisplay = (display: string) =>
      phaseDataInputEncoder.safeParse({ rules: { results: { display } } })
        .success;

    expect(withDisplay('titles')).toBe(true);
    expect(withDisplay('full')).toBe(true);
    expect(withDisplay('cards')).toBe(false);
  });

  it('keeps the results display it parses', () => {
    expect(
      phaseDataInputEncoder.parse({ rules: { results: { display: 'titles' } } })
        .rules,
    ).toEqual({ results: { display: 'titles' } });
  });
});

describe('updatePhaseDataInputEncoder', () => {
  it('takes in rulesPatch every rule that rules takes', () => {
    const { rules, rulesPatch } = updatePhaseDataInputEncoder.shape;

    expect(getRuleKeys(rulesPatch)).toEqual(getRuleKeys(rules));
  });
});

function getRuleKeys(schema: unknown): unknown {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return getRuleKeys(schema.unwrap());
  }
  if (schema instanceof z.ZodObject) {
    return Object.fromEntries(
      Object.entries(schema.shape).map(([key, value]) => [
        key,
        getRuleKeys(value),
      ]),
    );
  }
  return 'rule';
}
