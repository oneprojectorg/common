import { describe, expect, it } from 'vitest';

import { ConflictError } from '../../../utils/error';
import { getPhaseFormSchemaId } from './getPhaseFormSchemaId';

const PROPOSAL_FORM = '00000000-0000-4000-8000-000000000001';
const REVIEW_FORM = '00000000-0000-4000-8000-000000000002';
const SECOND_PROPOSAL_FORM = '00000000-0000-4000-8000-000000000003';

describe('getPhaseFormSchemaId', () => {
  it('returns the id of the one link of the type and ignores links of other types', () => {
    const phase = {
      formSchemas: [
        { id: REVIEW_FORM, type: 'review' as const },
        { id: PROPOSAL_FORM, type: 'proposal' as const },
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
        phase: { formSchemas: [{ id: REVIEW_FORM, type: 'review' }] },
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
            { id: PROPOSAL_FORM, type: 'proposal' },
            { id: SECOND_PROPOSAL_FORM, type: 'proposal' },
          ],
        },
        type: 'proposal',
      }),
    ).toThrow(ConflictError);
  });
});
