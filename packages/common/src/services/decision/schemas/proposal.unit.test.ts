import { describe, expect, it } from 'vitest';

import {
  PROPOSAL_SUBMITTER_FACE_PILE_MAX,
  proposalSchema,
  proposalSubmittersListSchema,
} from './proposal';

describe('proposalSubmittersListSchema', () => {
  const sampleEntry = {
    slug: 'alice',
    name: 'Alice',
    avatarImage: { name: 'avatars/alice.png' },
  };

  it('accepts a sample at the cap and a larger reported total', () => {
    const atCap = Array.from(
      { length: PROPOSAL_SUBMITTER_FACE_PILE_MAX },
      () => sampleEntry,
    );

    const parsed = proposalSubmittersListSchema.parse({
      items: atCap,
      total: 9999,
    });

    expect(parsed.items).toHaveLength(PROPOSAL_SUBMITTER_FACE_PILE_MAX);
    expect(parsed.total).toBe(9999);
  });

  it('rejects a sample that exceeds the face-pile cap', () => {
    const overCap = Array.from(
      { length: PROPOSAL_SUBMITTER_FACE_PILE_MAX + 1 },
      () => sampleEntry,
    );

    expect(() =>
      proposalSubmittersListSchema.parse({
        items: overCap,
        total: overCap.length,
      }),
    ).toThrow();
  });

  it('rejects a sample keyed by anything but items', () => {
    expect(() =>
      proposalSubmittersListSchema.parse({
        submitters: [sampleEntry],
        total: 1,
      }),
    ).toThrow();
  });
});

const submitter = {
  id: '7d9a41a1-1111-4f6f-9e58-6f4c2a3b1d10',
  slug: 'ada-lovelace',
  name: 'Participant 7',
  avatarImage: { id: 'av-1', name: 'avatar.png' },
};

const baseProposal = {
  id: '4d1f9f7e-2222-4b8a-8f0a-9d3c5e6a7b81',
  processInstanceId: '9c2e8d6b-3333-4c1d-9a7f-1e2d3c4b5a60',
  proposalData: { title: 'Shade the plaza' },
  visibility: 'public',
  profileId: '1a2b3c4d-4444-4e5f-8a9b-0c1d2e3f4a52',
  profile: { name: 'Shade the plaza' },
};

describe('proposalSchema submittedBy redaction', () => {
  it('keeps a named author intact', () => {
    const parsed = proposalSchema.parse({
      ...baseProposal,
      submittedBy: { ...submitter, isAnonymous: false },
    });

    expect(parsed.submittedBy).toMatchObject({
      slug: 'ada-lovelace',
      avatarImage: { id: 'av-1' },
    });
  });

  it('redacts an anonymous author at the parse, whatever reader forgot to', () => {
    const parsed = proposalSchema.parse({
      ...baseProposal,
      submittedBy: { ...submitter, isAnonymous: true },
    });

    expect(parsed.submittedBy).toMatchObject({
      name: 'Participant 7',
      slug: '',
      avatarImage: null,
      isAnonymous: true,
    });
  });
});
