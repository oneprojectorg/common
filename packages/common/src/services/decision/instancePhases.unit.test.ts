import { describe, expect, it, vi } from 'vitest';

import type { ProcessPhaseWithProfile } from './phaseHelpers';
import type { FormJsonSchema } from './types';

vi.mock('@op/db/client', () => ({
  db: {},
  asc: () => undefined,
  eq: () => undefined,
  inArray: () => undefined,
}));

const { attachPhaseRows, toPhases } = await import('./instancePhases');

const BLOB_FORM_ID = '00000000-0000-4000-8000-0000000000f1';
const ROW_FORM_ID = '00000000-0000-4000-8000-0000000000f2';

const rowForm: FormJsonSchema = {
  type: 'object',
  properties: { row: { type: 'string' } },
};

const blobPhases = [
  {
    phaseId: 'submission',
    name: 'Blob submission',
    startDate: '2026-01-01',
    formSchemaId: BLOB_FORM_ID,
  },
  {
    phaseId: 'voting',
    name: 'Blob voting',
    rubricTemplate: { type: 'object', properties: { stale: {} } },
    reviewFormSchema: { type: 'object', properties: { stale: {} } },
    formSchemas: [{ id: ROW_FORM_ID, type: 'review' }],
  },
];

const resolvedBlobPhases = [
  {
    phaseId: 'submission',
    name: 'Blob submission',
    startDate: '2026-01-01',
    unlistedProposalFormSchemaIds: [BLOB_FORM_ID],
  },
  // A blob phase has no links, so its stored rubric and form list are dropped.
  { phaseId: 'voting', name: 'Blob voting' },
];

const instance = {
  id: 'instance-1',
  instanceData: { phases: blobPhases },
};

const storedPhases: ProcessPhaseWithProfile[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    profileId: 'profile-1',
    sortOrder: 0,
    data: { phaseId: 'submission', startDate: '2026-02-01' },
    formSchemas: [
      { type: 'proposal', formSchemaId: ROW_FORM_ID, schema: rowForm },
    ],
    name: 'Stored submission',
    slug: 'submission-slug',
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    profileId: 'profile-2',
    sortOrder: 1,
    data: { description: 'No stored phaseId' },
    formSchemas: [],
    name: 'Stored review',
    slug: 'review-slug',
  },
];

describe('toPhases', () => {
  it('builds each phase from its stored phase and keeps its id and slug, in order', () => {
    expect(toPhases({ instance, storedPhases })).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        slug: 'submission-slug',
        phaseId: 'submission',
        name: 'Stored submission',
        startDate: '2026-02-01',
        formSchemas: [
          { type: 'proposal', formSchemaId: ROW_FORM_ID, schema: rowForm },
        ],
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        slug: 'review-slug',
        phaseId: 'review-slug',
        name: 'Stored review',
        description: 'No stored phaseId',
        formSchemas: [],
      },
    ]);
  });

  it('falls back to the blob phases with a null id and slug, and each pointer outside the list, when there are no stored phases', () => {
    expect(toPhases({ instance, storedPhases: [] })).toEqual(
      resolvedBlobPhases.map((phase) => ({ ...phase, id: null, slug: null })),
    );
  });

  it('returns no phases when there are no stored or blob phases', () => {
    expect(
      toPhases({
        instance: { id: 'instance-2', instanceData: {} },
        storedPhases: [],
      }),
    ).toEqual([]);
  });
});

describe('attachPhaseRows', () => {
  it('attaches the stored phases without ids', () => {
    const result = attachPhaseRows({ instance, storedPhases });

    expect(result.phases).toEqual([
      {
        phaseId: 'submission',
        name: 'Stored submission',
        startDate: '2026-02-01',
        formSchemas: [
          { type: 'proposal', formSchemaId: ROW_FORM_ID, schema: rowForm },
        ],
      },
      {
        phaseId: 'review-slug',
        name: 'Stored review',
        description: 'No stored phaseId',
        formSchemas: [],
      },
    ]);
    expect(result.id).toBe('instance-1');
  });

  it('attaches the blob phases without ids, with each pointer outside the list, when there are no stored phases', () => {
    expect(attachPhaseRows({ instance, storedPhases: [] }).phases).toEqual(
      resolvedBlobPhases,
    );
  });
});
