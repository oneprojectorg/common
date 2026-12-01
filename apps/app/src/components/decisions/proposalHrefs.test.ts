import { describe, expect, it } from 'vitest';

import {
  DEVELOP_FROM_PARAM,
  decisionProposalDevelopHref,
  getDevelopBackHref,
} from './proposalHrefs';

function getBackHrefFromLink(href: string) {
  const from = new URL(href, 'https://app.test').searchParams.get(
    DEVELOP_FROM_PARAM,
  );

  return getDevelopBackHref({ decisionSlug: 'decision', from });
}

describe('develop editor origin', () => {
  it('returns to the category page that opened the editor', () => {
    const href = decisionProposalDevelopHref({
      decisionSlug: 'decision',
      profileId: 'entry',
      from: '/decisions/decision/current?developCategory=parks',
    });

    expect(getBackHrefFromLink(href)).toBe(
      '/decisions/decision/current?developCategory=parks',
    );
  });

  it('returns to the root screen when the link has no origin', () => {
    const href = decisionProposalDevelopHref({
      decisionSlug: 'decision',
      profileId: 'entry',
    });

    expect(getBackHrefFromLink(href)).toBe('/decisions/decision/current');
  });

  it.each([
    '/decisions/other/current?developCategory=parks',
    '/decisions/decision/proposal/entry',
    '/decisions/decision/current/../../other/current',
    '//example.com/decisions/decision/current',
    'https://example.com/decisions/decision/current',
  ])('returns to the root screen for the origin %s', (from) => {
    expect(getDevelopBackHref({ decisionSlug: 'decision', from })).toBe(
      '/decisions/decision/current',
    );
  });
});
