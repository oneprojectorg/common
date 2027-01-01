import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { enrolmentStepFor, isVoterEnrolled } from './voterEnrolment';

// Only so the module loads; the functions under test are pure.
vi.mock('@op/db/client', () => ({
  and: vi.fn(),
  db: {},
  eq: vi.fn(),
  isNull: vi.fn(),
  sql: vi.fn(),
}));

const timestampArbitrary = fc.oneof(
  fc.date({ noInvalidDate: true }),
  fc.date({ noInvalidDate: true }).map((date) => date.toISOString()),
);

const termIdArbitrary = fc.option(fc.uuid(), { nil: null });

describe('isVoterEnrolled', () => {
  it('given a row with any Date or string timestamp, then the voter is enrolled', () => {
    fc.assert(
      fc.property(timestampArbitrary, (enrolledAt) => {
        expect(isVoterEnrolled({ enrolledAt })).toBe(true);
      }),
    );
  });

  it('given no row or a row with no timestamp, then the voter is not enrolled', () => {
    expect(isVoterEnrolled(null)).toBe(false);
    expect(isVoterEnrolled(undefined)).toBe(false);
    expect(isVoterEnrolled({ enrolledAt: null })).toBe(false);
  });
});

describe('enrolmentStepFor', () => {
  it('given a row with an enrolledAt, then the step is enrolled unless it lacks a category the rule now requires', () => {
    fc.assert(
      fc.property(
        termIdArbitrary,
        fc.date({ noInvalidDate: true }),
        fc.boolean(),
        (taxonomyTermId, enrolledAt, categoryRequired) => {
          expect(
            enrolmentStepFor({
              row: { taxonomyTermId, enrolledAt },
              categoryRequired,
            }),
          ).toBe(
            !taxonomyTermId && categoryRequired
              ? 'awaiting_category'
              : 'enrolled',
          );
        },
      ),
    );
  });

  it('given a row with a term and no enrolledAt, then the step is awaiting_attestation whatever the category flag', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.boolean(),
        (taxonomyTermId, categoryRequired) => {
          expect(
            enrolmentStepFor({
              row: { taxonomyTermId, enrolledAt: null },
              categoryRequired,
            }),
          ).toBe('awaiting_attestation');
        },
      ),
    );
  });

  it('given no row or a row with no term, then the step is awaiting_category iff a category is required', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(null, { taxonomyTermId: null, enrolledAt: null }),
        fc.boolean(),
        (row, categoryRequired) => {
          expect(enrolmentStepFor({ row, categoryRequired })).toBe(
            categoryRequired ? 'awaiting_category' : 'awaiting_attestation',
          );
        },
      ),
    );
  });

  it('given any row and flag, then awaiting_category is reached by exactly the voters with no term who must hold one', () => {
    fc.assert(
      fc.property(
        fc.option(
          fc.record({
            taxonomyTermId: termIdArbitrary,
            enrolledAt: fc.option(fc.date({ noInvalidDate: true }), {
              nil: null,
            }),
          }),
          { nil: null },
        ),
        fc.boolean(),
        (row, categoryRequired) => {
          const step = enrolmentStepFor({ row, categoryRequired });
          const lacksCategory = categoryRequired && !row?.taxonomyTermId;
          expect(step === 'awaiting_category').toBe(lacksCategory);
          expect(step === 'enrolled').toBe(
            isVoterEnrolled(row) && !lacksCategory,
          );
        },
      ),
    );
  });
});
