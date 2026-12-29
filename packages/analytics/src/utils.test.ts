import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  flushAnalytics,
  trackImageUpload,
  trackRelationshipAdded,
  trackResultsPublished,
  trackUserPost,
} from './utils';

const { capture, flush } = vi.hoisted(() => ({
  capture: vi.fn(),
  flush: vi.fn<() => Promise<void>>(),
}));

vi.mock('./client', () => ({
  default: () => ({
    capture,
    flush,
    identify() {},
    async shutdown() {},
  }),
}));

const lastEvent = () => capture.mock.calls.at(-1)?.[0];

describe('trackUserPost', () => {
  afterEach(() => {
    capture.mockReset();
  });

  it('reports an image attachment with its mime type', async () => {
    await trackUserPost('user-1', 'look', [
      { metadata: { mimetype: 'image/png' } },
    ]);

    expect(lastEvent()).toMatchObject({
      distinctId: 'user-1',
      event: 'user_posted',
      properties: { media: 'image', file_type: 'image/png', has_text: true },
    });
  });

  it('reports a video attachment', async () => {
    await trackUserPost('user-1', '', [
      { metadata: { mimetype: 'video/mp4' } },
    ]);

    expect(lastEvent()?.properties).toMatchObject({ media: 'video' });
  });

  it('reports a pdf attachment', async () => {
    await trackUserPost('user-1', '', [
      { metadata: { mimetype: 'application/pdf' } },
    ]);

    expect(lastEvent()?.properties).toMatchObject({ media: 'pdf' });
  });

  it('reports any other attachment as a file', async () => {
    await trackUserPost('user-1', '', [
      { metadata: { mimetype: 'application/zip' } },
    ]);

    expect(lastEvent()?.properties).toMatchObject({
      media: 'file',
      file_type: 'application/zip',
    });
  });

  it('reports an attachment without a mime type as a file with no file_type', async () => {
    await trackUserPost('user-1', '', [{}]);

    expect(lastEvent()?.properties).toMatchObject({ media: 'file' });
    expect(lastEvent()?.properties).not.toHaveProperty('file_type');
  });

  it('reports the attachment, not the link, when a post has both', async () => {
    await trackUserPost('user-1', 'see https://a.example', [
      { metadata: { mimetype: 'image/png' } },
    ]);

    expect(lastEvent()?.properties).toMatchObject({ media: 'image' });
    expect(lastEvent()?.properties).not.toHaveProperty('links_count');
  });

  it('reports a text with links as a link post and counts them', async () => {
    await trackUserPost(
      'user-1',
      'see https://a.example and https://b.example',
      [],
    );

    expect(lastEvent()?.properties).toMatchObject({
      media: 'link',
      links_count: 2,
    });
  });

  it('reports plain text with its trimmed length', async () => {
    await trackUserPost('user-1', '  hello  ', []);

    expect(lastEvent()?.properties).toMatchObject({
      media: 'text_only',
      has_text: true,
      text_length: 5,
    });
  });

  it('reports an empty post as text only without text', async () => {
    await trackUserPost('user-1', '', []);

    expect(lastEvent()?.properties).toMatchObject({
      media: 'text_only',
      has_text: false,
      text_length: 0,
    });
  });
});

describe('trackImageUpload', () => {
  afterEach(() => {
    capture.mockReset();
  });

  it.each([
    ['profile', false, 'profile_picture_successfully_uploaded'],
    ['profile', true, 'profile_picture_successfully_edited'],
    ['banner', false, 'banner_picture_successfully_uploaded'],
    ['banner', true, 'banner_picture_successfully_edited'],
  ] as const)(
    'reports a %s image with isEdit %s as %s',
    async (imageType, isEdit, event) => {
      await trackImageUpload('user-1', imageType, isEdit);

      expect(lastEvent()).toMatchObject({ distinctId: 'user-1', event });
    },
  );
});

describe('trackRelationshipAdded', () => {
  afterEach(() => {
    capture.mockReset();
  });

  it('reports one general event plus one canonical type per funding relationship', async () => {
    await trackRelationshipAdded('user-1', [
      'funding',
      'funds',
      'fundedBy',
      'fundedby',
      'mutualfunding',
      'partner',
    ]);

    const events = capture.mock.calls.map(([event]) => event);
    expect(events[0]).toMatchObject({
      event: 'user_added_relationship',
      properties: { relationship_count: 6 },
    });
    expect(events.slice(1).map((event) => event.properties?.type)).toEqual([
      'funds',
      'funds',
      'fundedby',
      'fundedby',
      'mutualfunding',
    ]);
  });

  it('reports only the general event when no relationship is a funding one', async () => {
    await trackRelationshipAdded('user-1', ['partner']);

    expect(capture).toHaveBeenCalledTimes(1);
  });
});

describe('flushAnalytics', () => {
  afterEach(() => {
    flush.mockReset();
  });

  it('sends the queued events to PostHog', async () => {
    flush.mockResolvedValue(undefined);

    await flushAnalytics();

    expect(flush).toHaveBeenCalledOnce();
  });

  it('rejects when PostHog fails to receive the events', async () => {
    flush.mockRejectedValue(new Error('PostHog unavailable'));

    await expect(flushAnalytics()).rejects.toThrow('PostHog unavailable');
  });
});

describe('trackResultsPublished', () => {
  afterEach(() => {
    capture.mockReset();
  });

  it('attributes a manual publish to the admin and names them', async () => {
    await trackResultsPublished({
      processId: 'process-1',
      publishedByUserId: 'admin-1',
      path: 'selection_confirmed',
      winnerCount: 3,
      isRepublish: false,
    });

    expect(lastEvent()).toMatchObject({
      distinctId: 'admin-1',
      event: 'results_published',
      properties: {
        process_id: 'process-1',
        path: 'selection_confirmed',
        winner_count: 3,
        is_republish: false,
        trigger: 'manual',
        published_by_user_id: 'admin-1',
      },
    });
  });

  it('attributes an automatic publish to the process without a person', async () => {
    await trackResultsPublished({
      processId: 'process-1',
      path: 'phase_advance',
      winnerCount: 0,
      isRepublish: true,
    });

    expect(lastEvent()).toMatchObject({
      distinctId: 'process-1',
      event: 'results_published',
      properties: {
        process_id: 'process-1',
        trigger: 'automatic',
        $process_person_profile: false,
        is_republish: true,
      },
    });
    expect(lastEvent()?.properties).not.toHaveProperty('published_by_user_id');
  });
});
