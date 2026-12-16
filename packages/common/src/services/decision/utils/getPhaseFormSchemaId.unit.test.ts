import { describe, expect, it } from 'vitest';

import { ConflictError } from '../../../utils/error';
import type { FormJsonSchema } from '../types';
import { getPhaseFormSchemaId } from './getPhaseFormSchemaId';

const PROPOSAL_FORM = '00000000-0000-4000-8000-000000000001';
const REVIEW_FORM = '00000000-0000-4000-8000-000000000002';
const SECOND_PROPOSAL_FORM = '00000000-0000-4000-8000-000000000003';

const schema: FormJsonSchema = { type: 'object', properties: {} };

describe('getPhaseFormSchemaId', () => {
  it('returns the id of the one link of the type and ignores links of other types', () => {
    const phase = {
      formSchemas: [
        { type: 'review' as const, formSchemaId: REVIEW_FORM, schema },
        { type: 'proposal' as const, formSchemaId: PROPOSAL_FORM, schema },
      ],
    };

    expect(getPhaseFormSchemaId({ phase, type: 'proposal' })).toBe(
      PROPOSAL_FORM,
    );
    expect(getPhaseFormSchemaId({ phase, type: 'review' })).toBe(REVIEW_FORM);
  });

  it('returns null when the phase has no link of the type, or no links at all', () => {
    expect(
      getPhaseFormSchemaId({
        phase: {
          formSchemas: [{ type: 'review', formSchemaId: REVIEW_FORM, schema }],
        },
        type: 'proposal',
      }),
    ).toBeNull();
    expect(
      getPhaseFormSchemaId({ phase: { formSchemas: [] }, type: 'proposal' }),
    ).toBeNull();
    expect(getPhaseFormSchemaId({ phase: {}, type: 'proposal' })).toBeNull();
  });

  it('throws a conflict when the phase has two links of the type', () => {
    expect(() =>
      getPhaseFormSchemaId({
        phase: {
          formSchemas: [
            { type: 'proposal', formSchemaId: PROPOSAL_FORM, schema },
            { type: 'proposal', formSchemaId: SECOND_PROPOSAL_FORM, schema },
          ],
        },
        type: 'proposal',
      }),
    ).toThrow(ConflictError);
  });

  it('returns a proposal form held outside the list, but never as a review form', () => {
    const phase = { unlistedProposalFormSchemaIds: [PROPOSAL_FORM] };

    expect(getPhaseFormSchemaId({ phase, type: 'proposal' })).toBe(
      PROPOSAL_FORM,
    );
    expect(getPhaseFormSchemaId({ phase, type: 'review' })).toBeNull();
  });

  it('throws a conflict when the phase has a proposal link and a proposal form outside the list', () => {
    expect(() =>
      getPhaseFormSchemaId({
        phase: {
          formSchemas: [
            { type: 'proposal', formSchemaId: PROPOSAL_FORM, schema },
          ],
          unlistedProposalFormSchemaIds: [SECOND_PROPOSAL_FORM],
        },
        type: 'proposal',
      }),
    ).toThrow(ConflictError);
  });
});
