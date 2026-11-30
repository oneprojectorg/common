import { afterEach, describe, expect, it, vi } from 'vitest';

import { trackUserPost } from './utils';

const { capture } = vi.hoisted(() => ({
  capture: vi.fn(),
}));

vi.mock('./client', () => ({
  default: () => ({
    capture,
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
