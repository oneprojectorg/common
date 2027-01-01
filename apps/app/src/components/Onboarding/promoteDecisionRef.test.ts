import { getProposalPath } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import { getPromoteDecisionRef } from './promoteDecisionRef';

const params = (values: Record<string, string>) => new URLSearchParams(values);
const instanceId = '3f6b8f6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

describe('getPromoteDecisionRef', () => {
  it('prefers the decision parameter', () => {
    expect(
      getPromoteDecisionRef(
        params({ decision: instanceId }),
        '/en/decisions/other-slug',
      ),
    ).toEqual({ kind: 'instanceId', value: instanceId });
  });

  it('ignores a decision parameter that is not an id', () => {
    expect(
      getPromoteDecisionRef(params({ decision: 'nope' }), '/en/decisions/s'),
    ).toEqual({ kind: 'slug', value: 's' });
  });

  it('reads the slug from a proposal path the app builds', () => {
    const path = `/en${getProposalPath({ decisionSlug: 'garden', proposalProfileId: 'p1' })}`;

    expect(getPromoteDecisionRef(params({}), path)).toEqual({
      kind: 'slug',
      value: 'garden',
    });
  });

  it('reads the slug from a decision page without a locale', () => {
    expect(getPromoteDecisionRef(params({}), '/decisions/garden')).toEqual({
      kind: 'slug',
      value: 'garden',
    });
  });

  it('reads the instance id from a legacy profile decision path', () => {
    expect(
      getPromoteDecisionRef(
        params({}),
        `/en/profile/org/decisions/${instanceId}`,
      ),
    ).toEqual({ kind: 'instanceId', value: instanceId });
  });

  it('finds no decision outside a decision path', () => {
    expect(getPromoteDecisionRef(params({}), '/en/profile/org')).toBeNull();
  });
});
