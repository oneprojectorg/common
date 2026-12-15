import { describe, expect, it } from 'vitest';

import { getProposalScopeInput } from './proposalExportScope';

describe('getProposalScopeInput', () => {
  it('asks for the whole phase when the choice is all, whatever was picked', () => {
    expect(
      getProposalScopeInput({
        scope: { choice: 'all', pickedIds: new Set(['proposal-1']) },
        phaseId: 'review',
      }),
    ).toEqual({ scope: { type: 'phase', phaseId: 'review' } });
  });

  it('asks for the picked proposals when the choice is selected', () => {
    expect(
      getProposalScopeInput({
        scope: {
          choice: 'selected',
          pickedIds: new Set(['proposal-1', 'proposal-2']),
        },
        phaseId: 'review',
      }),
    ).toEqual({
      scope: { type: 'proposals', proposalIds: ['proposal-1', 'proposal-2'] },
    });
  });

  it('asks for the whole process when the process export keeps all', () => {
    expect(
      getProposalScopeInput({
        scope: { choice: 'all', pickedIds: new Set(['proposal-1']) },
        phaseId: 'review',
        exportScope: 'process',
      }),
    ).toEqual({ scope: { type: 'process' } });
  });

  it('asks for the picked proposals when the process export keeps some', () => {
    expect(
      getProposalScopeInput({
        scope: { choice: 'selected', pickedIds: new Set(['proposal-1']) },
        phaseId: 'review',
        exportScope: 'process',
      }),
    ).toEqual({ scope: { type: 'proposals', proposalIds: ['proposal-1'] } });
  });
});
