import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import {
  type VoterEnrolmentWebStep,
  enrolmentStepFor,
  isVoterEnrolled,
  smsEnrolmentStepFor,
} from './voterEnrolment';

// The functions under test are pure; the module only needs the client to load.
vi.mock('@op/db/client', () => ({
  and: vi.fn(),
  db: {},
  eq: vi.fn(),
  sql: vi.fn(),
}));

const timestampArbitrary = fc.oneof(
  fc.date({ noInvalidDate: true }),
  fc.date({ noInvalidDate: true }).map((date) => date.toISOString()),
);

const termIdArbitrary = fc.option(fc.uuid(), { nil: null });

const webStepArbitrary = fc.constantFrom<VoterEnrolmentWebStep>(
  'awaiting_category',
  'awaiting_attestation',
  'enrolled',
);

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
  it('given a row with an enrolledAt, then the step is enrolled whatever the term or the category flag', () => {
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
          ).toBe('enrolled');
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

  it('given any row and flag, then awaiting_category is reached only by a voter with no term who must hold one', () => {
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
          expect(step === 'awaiting_category').toBe(
            categoryRequired && !row?.taxonomyTermId && !row?.enrolledAt,
          );
          expect(step === 'enrolled').toBe(isVoterEnrolled(row));
        },
      ),
    );
  });
});

describe('smsEnrolmentStepFor', () => {
  it('given any web step, then SMS asks for an address iff the web step is awaiting_category, and to agree otherwise', () => {
    fc.assert(
      fc.property(webStepArbitrary, (step) => {
        expect(smsEnrolmentStepFor(step)).toBe(
          step === 'awaiting_category' ? 'awaiting_address' : 'awaiting_agree',
        );
      }),
    );
  });
});
