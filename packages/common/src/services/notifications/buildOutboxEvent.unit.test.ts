import { Events } from '@op/events';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { buildOutboxEvent } from './buildOutboxEvent';

describe('buildOutboxEvent', () => {
  it('builds a typed Inngest event from a proposalComment row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      proposalId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.proposalCommentPosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.proposalCommentPosted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a comment/posted row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      parentPostId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.commentPosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.commentPosted.name,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a projectUpdate/posted row', () => {
    const id = randomUUID();
    const payload = {
      postId: randomUUID(),
      projectProfileId: randomUUID(),
      authorProfileId: randomUUID(),
    };

    const event = buildOutboxEvent({
      id,
      eventName: Events.projectUpdatePosted.name,
      payload,
    });

    expect(event).toEqual({
      id,
      name: Events.projectUpdatePosted.name,
      data: payload,
    });
  });

  it.each([
    Events.projectStewardAccepted.name,
    Events.projectStewardDeclined.name,
  ])('builds a typed Inngest event from a %s row', (eventName) => {
    const id = randomUUID();
    const payload = {
      stewardLinkId: randomUUID(),
      projectProfileId: randomUUID(),
      stewardProfileId: randomUUID(),
      actorAuthUserId: randomUUID(),
    };

    expect(buildOutboxEvent({ id, eventName, payload })).toEqual({
      id,
      name: eventName,
      data: payload,
    });
  });

  it('builds a typed Inngest event from a project/archived row', () => {
    const id = randomUUID();
    const payload = {
      statusUpdateId: randomUUID(),
      projectProfileId: randomUUID(),
      actorAuthUserId: randomUUID(),
    };

    expect(
      buildOutboxEvent({ id, eventName: Events.projectArchived.name, payload }),
    ).toEqual({ id, name: Events.projectArchived.name, data: payload });
  });

  it('throws on an event name the relay does not know', () => {
    expect(() =>
      buildOutboxEvent({
        id: randomUUID(),
        eventName: 'unknown/event',
        payload: {},
      }),
    ).toThrow(/unknown\/event/);
  });

  it('throws on a payload that fails the event schema', () => {
    expect(() =>
      buildOutboxEvent({
        id: randomUUID(),
        eventName: Events.proposalCommentPosted.name,
        payload: { postId: 'not-a-uuid' },
      }),
    ).toThrow();
  });
});
