import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  flushAnalytics,
  isFeatureEnabled,
  trackImageUpload,
  trackRelationshipAdded,
  trackUserPost,
} from './utils';

const { posthogCapture, posthogFlush, posthogIsFeatureEnabled } = vi.hoisted(
  () => ({
    posthogCapture: vi.fn(),
    posthogFlush: vi.fn<() => Promise<void>>(),
    posthogIsFeatureEnabled: vi.fn<() => Promise<boolean | undefined>>(),
  }),
);

vi.mock('./client', () => ({
  default: () => ({
    capture: posthogCapture,
    flush: posthogFlush,
    identify() {},
    isFeatureEnabled: posthogIsFeatureEnabled,
    async shutdown() {},
  }),
}));

describe('isFeatureEnabled', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    posthogIsFeatureEnabled.mockReset();
  });

  it('given a development build, when a flag is read, then it is on without asking PostHog', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    posthogIsFeatureEnabled.mockResolvedValue(false);

    await expect(isFeatureEnabled('sms-signup', 'server')).resolves.toBe(true);
    expect(posthogIsFeatureEnabled).not.toHaveBeenCalled();
  });

  it('given an end-to-end run, when a flag is read, then it is on without asking PostHog', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_E2E', 'true');
    posthogIsFeatureEnabled.mockResolvedValue(false);

    await expect(isFeatureEnabled('sms-signup', 'server')).resolves.toBe(true);
    expect(posthogIsFeatureEnabled).not.toHaveBeenCalled();
  });

  it('given a deployed build, when a flag is read, then PostHog decides', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_E2E', '');
    posthogIsFeatureEnabled.mockResolvedValue(true);

    await expect(isFeatureEnabled('sms-signup', 'server')).resolves.toBe(true);
    expect(posthogIsFeatureEnabled).toHaveBeenCalledWith(
      'sms-signup',
      'server',
    );
  });

  it('given a deployed build and PostHog has no answer, when a flag is read, then it is off', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_E2E', '');
    posthogIsFeatureEnabled.mockResolvedValue(undefined);

    await expect(isFeatureEnabled('sms-signup', 'server')).resolves.toBe(false);
  });
});

describe('trackUserPost', () => {
  afterEach(() => {
    posthogCapture.mockReset();
  });

  it.each([
    ['image/png', 'image'],
    ['video/mp4', 'video'],
    ['application/pdf', 'pdf'],
    ['text/csv', 'file'],
  ])(
    'reports a post with a %s attachment as %s media',
    async (mimetype, media) => {
      await trackUserPost('user-1', ' Hello ', [{ metadata: { mimetype } }]);

      expect(posthogCapture).toHaveBeenCalledWith({
        distinctId: 'user-1',
        event: 'user_posted',
        properties: {
          media,
          file_type: mimetype,
          has_text: true,
          text_length: 5,
        },
      });
    },
  );

  it('reports a post without attachments by its link count', async () => {
    await trackUserPost('user-1', 'See https://a.test and https://b.test', []);

    expect(posthogCapture).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'user_posted',
      properties: {
        media: 'link',
        links_count: 2,
        has_text: true,
        text_length: 37,
      },
    });
  });

  it('reports a post with neither attachments nor links as text only', async () => {
    await trackUserPost('user-1', '   ', []);

    expect(posthogCapture).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'user_posted',
      properties: { media: 'text_only', has_text: false, text_length: 0 },
    });
  });
});

describe('trackRelationshipAdded', () => {
  afterEach(() => {
    posthogCapture.mockReset();
  });

  it('reports each funding relationship by its type after the general event', async () => {
    await trackRelationshipAdded('user-1', [
      'funds',
      'fundedBy',
      'mutualfunding',
      'partner',
    ]);

    expect(posthogCapture.mock.calls.map(([call]) => call.properties)).toEqual([
      {
        relationship_types: ['funds', 'fundedBy', 'mutualfunding', 'partner'],
        relationship_count: 4,
      },
      { type: 'funds' },
      { type: 'fundedby' },
      { type: 'mutualfunding' },
    ]);
  });
});

describe('trackImageUpload', () => {
  afterEach(() => {
    posthogCapture.mockReset();
  });

  it.each([
    ['profile', false, 'profile_picture_successfully_uploaded'],
    ['profile', true, 'profile_picture_successfully_edited'],
    ['banner', false, 'banner_picture_successfully_uploaded'],
    ['banner', true, 'banner_picture_successfully_edited'],
  ] as const)(
    'reports a %s image with edit %s as %s',
    async (imageType, isEdit, event) => {
      await trackImageUpload('user-1', imageType, isEdit);

      expect(posthogCapture).toHaveBeenCalledWith({
        distinctId: 'user-1',
        event,
        properties: undefined,
      });
    },
  );
});

describe('flushAnalytics', () => {
  afterEach(() => {
    posthogFlush.mockReset();
    vi.restoreAllMocks();
  });

  it('sends the queued events to PostHog', async () => {
    posthogFlush.mockResolvedValue(undefined);

    await flushAnalytics();

    expect(posthogFlush).toHaveBeenCalledOnce();
  });

  it('resolves when PostHog fails to receive the events', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    posthogFlush.mockRejectedValue(new Error('PostHog unavailable'));

    await expect(flushAnalytics()).resolves.toBeUndefined();
  });
});
