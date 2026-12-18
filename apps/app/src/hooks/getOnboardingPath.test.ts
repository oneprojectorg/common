import { describe, expect, it } from 'vitest';

import { getOnboardingPath } from './useClaimAccount';

describe('getOnboardingPath', () => {
  it('carries the decision the visitor joined from', () => {
    const instanceId = '3f6b8f6e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
    const url = new URL(
      getOnboardingPath('/en/decisions/garden', {
        processInstanceId: instanceId,
      }),
      'https://example.org',
    );

    expect(url.pathname).toBe('/en/start');
    expect(url.searchParams.get('decision')).toBe(instanceId);
    expect(url.searchParams.get('redirect')).toBe('/en/decisions/garden');
  });

  it('leaves out the decision when there is none', () => {
    const url = new URL(getOnboardingPath('/en/info'), 'https://example.org');

    expect(url.searchParams.has('decision')).toBe(false);
  });
});
