import { describe, expect, it, vi } from 'vitest';

import { ValidationError } from '../../utils';
import { resolveAssignmentProposal } from './reviewHelpers';

vi.mock('server-only', () => ({}));

vi.mock('@op/db/client', () => ({ db: {} }));

vi.mock('@op/db/schema', () => ({
  ProposalReviewRequestState: { REQUESTED: 'requested' },
}));

vi.mock('./assert', () => ({ assertUserByAuthId: vi.fn() }));

vi.mock('./getInstance', () => ({ getInstance: vi.fn() }));

const assignmentWith = (proposalData: unknown) => ({
  proposal: { id: 'proposal-1', proposalData },
});

describe('resolveAssignmentProposal', () => {
  it('resolves an HTML-only proposal (no collaboration doc, has description)', () => {
    const resolved = resolveAssignmentProposal(
      assignmentWith({ description: '<p>hi</p>' }),
    );

    expect(resolved.proposalData.description).toBe('<p>hi</p>');
  });

  it('resolves a collaboration doc that has no version stamp', () => {
    const resolved = resolveAssignmentProposal(
      assignmentWith({ collaborationDocId: 'doc-1' }),
    );

    expect(resolved.id).toBe('proposal-1');
    expect(resolved.proposalData.collaborationDocId).toBe('doc-1');
    expect(resolved.proposalData.collaborationDocVersionId).toBeUndefined();
  });

  it('throws when the proposal has neither a collaboration doc nor description', () => {
    expect(() => resolveAssignmentProposal(assignmentWith({}))).toThrow(
      ValidationError,
    );
  });
});
