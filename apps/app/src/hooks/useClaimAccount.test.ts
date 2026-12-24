import { isSafeRedirectPath } from '@op/common/client';
import { SUPPORTED_LOCALES } from '@op/common/locales';
import fc from 'fast-check';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import en from '../lib/i18n/dictionaries/en.json';
import {
  getClaimEmailErrorMessage,
  getClaimPhoneErrorMessage,
  getOnboardingPath,
} from './useClaimAccount';

const t = createTranslator({ locale: 'en', messages: en });

describe('getClaimPhoneErrorMessage', () => {
  it('given the number already has an account, then the message is the one every other failed request gets', () => {
    const taken = getClaimPhoneErrorMessage(
      { ok: false, code: 'phone_exists' },
      t,
    );
    const other = getClaimPhoneErrorMessage(
      { ok: false, code: 'sms_send_failed' },
      t,
    );

    expect(taken).toBe(other);
    expect(taken).toBe(t('onboarding.phoneCodeNotSentError'));
    expect(taken).not.toMatch(/exists/i);
  });

  it('given the session already belongs to a full account, then the message says to reload', () => {
    expect(
      getClaimPhoneErrorMessage({ ok: false, alreadySignedIn: true }, t),
    ).toBe(t('onboarding.alreadySignedInError'));
  });
});

describe('getClaimEmailErrorMessage', () => {
  it('given the address already has an account, then the message is the one every other failed request gets', () => {
    const taken = getClaimEmailErrorMessage(
      { ok: false, code: 'email_exists' },
      t,
    );
    const other = getClaimEmailErrorMessage(
      { ok: false, code: 'over_email_send_rate_limit' },
      t,
    );

    expect(taken).toBe(other);
    expect(taken).toBe(t('onboarding.emailCodeNotSentError'));
    expect(taken).not.toMatch(/exists/i);
  });
});

describe('getOnboardingPath', () => {
  it('given a localized destination, then onboarding asks for personal details and returns there', () => {
    expect(getOnboardingPath('/es/decisions/pb/current')).toBe(
      '/es/start?promote=1&redirect=%2Fes%2Fdecisions%2Fpb%2Fcurrent',
    );
  });

  it('given personal details are not wanted, then the path says so', () => {
    expect(
      getOnboardingPath('/en/decisions/pb/current', { personalDetails: false }),
    ).toBe(
      '/en/start?promote=1&details=0&redirect=%2Fen%2Fdecisions%2Fpb%2Fcurrent',
    );
  });

  it('given an unsafe destination, then onboarding returns to the default locale root', () => {
    expect(getOnboardingPath('https://evil.example')).toBe(
      '/en/start?promote=1&redirect=%2F',
    );
  });
});

describe('getOnboardingPath properties', () => {
  const segmentArbitrary = fc.oneof(
    fc.constantFrom(...SUPPORTED_LOCALES, 'info', 'login', 'xx', 'EN', ''),
    fc.stringMatching(/^[a-z0-9%-]{1,8}$/),
  );

  const pathArbitrary = fc
    .tuple(
      fc.array(segmentArbitrary, { minLength: 1, maxLength: 4 }),
      fc.constantFrom('', '?a=1&b=2', '#top', '?redirect=/x'),
    )
    .map(([segments, suffix]) => `/${segments.join('/')}${suffix}`);

  const unsafeArbitrary = fc.constantFrom(
    '/',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/en',
    'javascript:alert(1)',
    '%2F%2Fevil.example',
    '%E0%A4%A',
  );

  // Paths built from locale-like segments make safe destinations common;
  // the rest are the shapes an attacker or a stale link might send.
  const destArbitrary = fc.oneof(
    pathArbitrary,
    unsafeArbitrary,
    fc.constant('%2Fes%2Fdecisions'),
    fc.string(),
  );

  const optionsArbitrary = fc.option(
    fc.record({ personalDetails: fc.option(fc.boolean(), { nil: undefined }) }),
    { nil: undefined },
  );

  const parse = (path: string) => {
    const [pathname, query = ''] = path.split('?', 2);
    return { pathname, params: new URLSearchParams(query) };
  };

  it('given any destination, then the path is /<supported locale>/start?promote=1', () => {
    fc.assert(
      fc.property(
        fc.option(destArbitrary, { nil: null }),
        optionsArbitrary,
        (dest, options) => {
          const path = getOnboardingPath(dest, options);
          const locale = path.split('/')[1];

          expect(SUPPORTED_LOCALES.some((l) => l === locale)).toBe(true);
          expect(path.startsWith(`/${locale}/start?promote=1`)).toBe(true);
          expect(parse(path).pathname).toBe(`/${locale}/start`);
        },
      ),
    );
  });

  it('given any destination, then details=0 is present iff personal details are explicitly not wanted', () => {
    fc.assert(
      fc.property(destArbitrary, optionsArbitrary, (dest, options) => {
        const path = getOnboardingPath(dest, options);

        expect(path.includes('&details=0')).toBe(
          options?.personalDetails === false,
        );
        expect(parse(path).params.get('details')).toBe(
          options?.personalDetails === false ? '0' : null,
        );
      }),
    );
  });

  it('given any destination, then the decoded redirect is the destination when it is safe and / otherwise', () => {
    fc.assert(
      fc.property(destArbitrary, optionsArbitrary, (dest, options) => {
        const { params } = parse(getOnboardingPath(dest, options));

        expect(params.getAll('redirect')).toEqual([
          isSafeRedirectPath(dest) ? dest : '/',
        ]);
        expect(params.get('promote')).toBe('1');
      }),
    );
  });

  it('given a destination under a supported locale, then onboarding runs in that locale', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SUPPORTED_LOCALES),
        fc.array(
          segmentArbitrary.map((segment) =>
            segment === 'login' ? 'logins' : segment,
          ),
          { maxLength: 3 },
        ),
        (locale, rest) => {
          const dest = ['', locale, ...rest].join('/');

          expect(isSafeRedirectPath(dest)).toBe(true);
          expect(getOnboardingPath(dest).startsWith(`/${locale}/start?`)).toBe(
            true,
          );
        },
      ),
    );
  });

  // An encoded path ('%2Fes%2F…') is left out: it is safe, yet onboarding
  // falls back to the default locale for it, which is not clearly intended.
  it('given any destination, then onboarding runs in the locale of its first path segment when the destination is safe, and in the default locale otherwise', () => {
    const localeAfterSlashArbitrary = fc
      .tuple(
        fc.array(segmentArbitrary, { minLength: 1, maxLength: 4 }),
        fc.constantFrom('', '?a=1', '#top', '/?a=1', '/#top'),
      )
      .map(([segments, suffix]) => `/${segments.join('/')}${suffix}`);

    fc.assert(
      fc.property(
        fc.option(fc.oneof(localeAfterSlashArbitrary, unsafeArbitrary), {
          nil: null,
        }),
        (dest) => {
          const firstSegment = dest?.split(/[/?#]/)[1];
          const expected =
            isSafeRedirectPath(dest) &&
            SUPPORTED_LOCALES.some((l) => l === firstSegment)
              ? firstSegment
              : 'en';

          expect(getOnboardingPath(dest).split('/')[1]).toBe(expected);
        },
      ),
    );
  });
});
