import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type EnrolledTerm,
  type VoterEnrolmentState,
  getEnrolledTerm,
  isOutsideEnrolledTerm,
} from './enrolledTerm';

type Enrolment = NonNullable<VoterEnrolmentState['enrolment']>;

// A small pool with near-misses (case, padding), so categories and labels
// collide often and a loose comparison would be caught.
const labelArbitrary: fc.Arbitrary<string> = fc.constantFrom(
  'North',
  'north',
  ' North',
  'North ',
  'South',
  'East Side',
  'Zona Sur',
  'الشمال',
);

const termArbitrary: fc.Arbitrary<EnrolledTerm> = fc.record({
  id: fc.uuid(),
  label: labelArbitrary,
});

const categoriesArbitrary = fc.uniqueArray(labelArbitrary, { maxLength: 4 });

const proposalWith = (category: string[]) => ({
  proposalData: { category, attachmentIds: [] },
});

const enrolmentArbitrary: fc.Arbitrary<Enrolment> = fc.record({
  step: fc.constantFrom<Enrolment['step']>(
    'awaiting_category',
    'awaiting_attestation',
    'enrolled',
  ),
  taxonomyTermId: fc.option(fc.oneof(fc.constant(''), fc.uuid()), {
    nil: null,
  }),
  termLabel: fc.option(fc.oneof(fc.constant(''), labelArbitrary), {
    nil: null,
  }),
  enrolledAt: fc.option(fc.date({ noInvalidDate: true }), { nil: null }),
});

const stateArbitrary: fc.Arbitrary<VoterEnrolmentState> = fc.record({
  rule: fc.option(
    fc.record({
      attestation: fc.string({ minLength: 1 }),
      boundary: fc.boolean(),
      chooseCategory: fc.boolean(),
    }),
    { nil: null },
  ),
  enrolment: fc.option(enrolmentArbitrary, { nil: null }),
});

describe('getEnrolledTerm', () => {
  it('given any enrolment state, then a term is returned iff the step is enrolled with a non-empty term id and label, and it echoes them', () => {
    fc.assert(
      fc.property(stateArbitrary, (state) => {
        const enrolment = state.enrolment;
        const expected =
          enrolment?.step === 'enrolled' &&
          enrolment.taxonomyTermId &&
          enrolment.termLabel
            ? { id: enrolment.taxonomyTermId, label: enrolment.termLabel }
            : null;

        expect(getEnrolledTerm(state)).toEqual(expected);
      }),
    );
  });

  it('given a state whose step is not enrolled, then no term is returned whatever the id and label', () => {
    fc.assert(
      fc.property(
        enrolmentArbitrary,
        fc.constantFrom<Enrolment['step']>(
          'awaiting_category',
          'awaiting_attestation',
        ),
        (enrolment, step) => {
          expect(
            getEnrolledTerm({ rule: null, enrolment: { ...enrolment, step } }),
          ).toBeNull();
        },
      ),
    );
  });
});

describe('isOutsideEnrolledTerm', () => {
  it('given no term, then no proposal is outside it', () => {
    fc.assert(
      fc.property(categoriesArbitrary, (categories) => {
        expect(
          isOutsideEnrolledTerm({
            proposal: proposalWith(categories),
            term: null,
          }),
        ).toBe(false);
      }),
    );
  });

  it('given a term, then a proposal is outside it iff its categories do not contain the label exactly', () => {
    fc.assert(
      fc.property(termArbitrary, categoriesArbitrary, (term, categories) => {
        expect(
          isOutsideEnrolledTerm({ proposal: proposalWith(categories), term }),
        ).toBe(!categories.includes(term.label));
      }),
    );
  });

  it('given a term, when its label is added anywhere in the categories, then the proposal is never outside it', () => {
    fc.assert(
      fc.property(
        termArbitrary,
        categoriesArbitrary,
        fc.nat(),
        (term, categories, at) => {
          const index = at % (categories.length + 1);
          const withLabel = [
            ...categories.slice(0, index),
            term.label,
            ...categories.slice(index),
          ];

          expect(
            isOutsideEnrolledTerm({ proposal: proposalWith(withLabel), term }),
          ).toBe(false);
        },
      ),
    );
  });
});
