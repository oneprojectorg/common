import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  flushAnalytics,
  trackImageUpload,
  trackProjectCreated,
  trackProjectDeleted,
  trackProjectFollowed,
  trackProjectUnfollowed,
  trackProjectUpdatePosted,
  trackProjectUpdateCadenceSet,
  trackProjectUpdated,
  trackRelationshipAdded,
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

describe('project events', () => {
  afterEach(() => {
    capture.mockReset();
  });

  it('reports a created project with ids and booleans only', async () => {
    await trackProjectCreated({
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
      processInstanceId: 'instance-1',
      hasLocation: true,
      hasWebsite: false,
      stewardProfileIds: ['steward-1', 'steward-2'],
      proposalCount: 2,
      updateCadence: { kind: 'interval', months: 3 },
    });

    expect(lastEvent()).toEqual({
      distinctId: 'user-1',
      event: 'project_created',
      properties: {
        project_id: 'project-1',
        profile_id: 'profile-1',
        process_instance_id: 'instance-1',
        has_location: true,
        has_website: false,
        update_cadence_kind: 'interval',
        update_cadence_months: 3,
        update_cadence_date_count: undefined,
        steward_profile_ids: ['steward-1', 'steward-2'],
        proposal_count: 2,
      },
    });
  });

  it('reports a set update cadence with its kind and how many dates it has', async () => {
    await trackProjectUpdateCadenceSet({
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
      hasLocation: false,
      hasWebsite: false,
      updateCadence: { kind: 'dates', dateCount: 2 },
      hasUpdateDue: true,
    });

    expect(lastEvent()).toMatchObject({
      event: 'project_update_cadence_set',
      properties: {
        project_id: 'project-1',
        update_cadence_kind: 'dates',
        update_cadence_date_count: 2,
        has_update_due: true,
      },
    });
  });

  it('reports an updated project from scratch with no process instance id', async () => {
    await trackProjectUpdated({
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
      hasLocation: false,
      hasWebsite: true,
    });

    expect(lastEvent()).toMatchObject({
      event: 'project_updated',
      properties: {
        project_id: 'project-1',
        profile_id: 'profile-1',
        has_location: false,
        has_website: true,
      },
    });
    expect(lastEvent()?.properties.process_instance_id).toBeUndefined();
  });

  it('reports a followed and an unfollowed project with their ids', async () => {
    const params = {
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
    };
    const properties = { project_id: 'project-1', profile_id: 'profile-1' };

    await trackProjectFollowed(params);
    expect(lastEvent()).toEqual({
      distinctId: 'user-1',
      event: 'project_followed',
      properties,
    });

    await trackProjectUnfollowed(params);
    expect(lastEvent()).toEqual({
      distinctId: 'user-1',
      event: 'project_unfollowed',
      properties,
    });
  });

  it('reports a deleted project with its ids', async () => {
    await trackProjectDeleted({
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
    });

    expect(lastEvent()).toEqual({
      distinctId: 'user-1',
      event: 'project_deleted',
      properties: { project_id: 'project-1', profile_id: 'profile-1' },
    });
  });

  it('reports a project update post with its ids and attachment count', async () => {
    await trackProjectUpdatePosted({
      userId: 'user-1',
      projectId: 'project-1',
      profileId: 'profile-1',
      postId: 'post-1',
      authorProfileId: 'organization-profile-1',
      attachmentCount: 2,
    });

    expect(lastEvent()).toEqual({
      distinctId: 'user-1',
      event: 'project_update_posted',
      properties: {
        project_id: 'project-1',
        profile_id: 'profile-1',
        post_id: 'post-1',
        author_profile_id: 'organization-profile-1',
        attachment_count: 2,
      },
    });
  });
});
