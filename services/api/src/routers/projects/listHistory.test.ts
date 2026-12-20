import { getCurrentProfileId } from '@op/common';
import {
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { and, db, eq } from '@op/db/client';
import {
  ModerationFlagStatus,
  ModerationSource,
  moderationFlags,
  posts,
  profileStatusUpdates,
  profileStewards,
  projects,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

const input = () => ({ projectId: randomUUID() });

const MILLISECONDS_PER_MINUTE = 60 * 1000;

/** The time `minutes` after `start`, as an ISO 8601 string. */
const minutesAfter = (start: string, minutes: number) =>
  new Date(
    new Date(start).getTime() + minutes * MILLISECONDS_PER_MINUTE,
  ).toISOString();

const insertStatus = ({
  profileId,
  status,
  createdAt,
  createdBy,
}: {
  profileId: string;
  status: string;
  createdAt: string;
  createdBy: { profileId: string };
}) =>
  db.insert(profileStatusUpdates).values({
    profileId,
    status,
    createdAt,
    createdByProfileId: createdBy.profileId,
  });

describeAccessTierGating('projects.listHistory', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listHistory(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listHistory(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listHistory(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.listHistory(input()));
    },
  ),
});

describe.concurrent('projects.listHistory', () => {
  it('merges creation, steward links and status changes, newest first', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const coSteward = await testData.createStewardOrganization();
    const start = project.createdAt ?? '';
    const { profileId } = project;

    await db.insert(profileStewards).values({
      profileId,
      stewardProfileId: coSteward.profileId,
      createdAt: minutesAfter(start, 1),
      acceptedAt: minutesAfter(start, 3),
    });
    await insertStatus({
      profileId,
      status: 'in_progress',
      createdAt: minutesAfter(start, 2),
      createdBy: steward,
    });
    await insertStatus({
      profileId,
      status: 'archived',
      createdAt: minutesAfter(start, 4),
      createdBy: coSteward,
    });
    await insertStatus({
      profileId,
      status: 'in_progress',
      createdAt: minutesAfter(start, 5),
      createdBy: steward,
    });
    await insertStatus({
      profileId,
      status: 'complete',
      createdAt: minutesAfter(start, 6),
      createdBy: steward,
    });

    const reader = await callerFor(await testData.createUser());
    const { items, next } = await reader.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });

    expect(next).toBeNull();
    expect(
      items.map(({ type, profile, status }) => ({
        type,
        profileId: profile?.id ?? null,
        status,
      })),
    ).toEqual([
      {
        type: 'status_changed',
        profileId: steward.profileId,
        status: defaultProjectStatus('complete'),
      },
      { type: 'restored', profileId: steward.profileId, status: null },
      { type: 'archived', profileId: coSteward.profileId, status: null },
      { type: 'steward_joined', profileId: coSteward.profileId, status: null },
      {
        type: 'status_changed',
        profileId: steward.profileId,
        status: defaultProjectStatus('in_progress'),
      },
      { type: 'steward_added', profileId: coSteward.profileId, status: null },
      // The created event tells of the steward set at creation.
      {
        type: 'created',
        profileId: await getCurrentProfileId(steward.admin.id),
        status: null,
      },
    ]);
    expect(items.map(({ stewards }) => stewards.map(({ id }) => id))).toEqual([
      [],
      [],
      [],
      [],
      [],
      [],
      [steward.profileId],
    ]);
    expect(items[0]?.profile).toMatchObject({
      id: steward.profileId,
      name: expect.any(String),
      slug: expect.any(String),
      type: 'org',
    });
  });

  it('pages through events that share a time with no duplicate and no gap', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const sameTime = minutesAfter(project.createdAt ?? '', 1);

    for (const status of ['in_progress', 'complete', 'in_progress']) {
      await insertStatus({
        profileId: project.profileId,
        status,
        createdAt: sameTime,
        createdBy: steward,
      });
    }
    const coSteward = await testData.createStewardOrganization();
    await db.insert(profileStewards).values({
      profileId: project.profileId,
      stewardProfileId: coSteward.profileId,
      createdAt: sameTime,
      acceptedAt: minutesAfter(sameTime, 1),
    });

    const caller = await callerFor(steward.admin);
    const all = await caller.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });

    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof caller.projects.listHistory>> =
        await caller.projects.listHistory({
          projectId: project.id,
          limit: 2,
          cursor,
        });
      expect(page.items.length).toBeLessThanOrEqual(2);
      paged.push(...page.items.map(({ id }) => id));
      cursor = page.next;
    } while (cursor);

    expect(all.items).toHaveLength(6);
    expect(paged).toEqual(all.items.map(({ id }) => id));
    expect(new Set(paged).size).toBe(paged.length);
  });

  it('keeps the ask and the later join of a steward linked at creation but accepted afterwards', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [stillPending, acceptedLater, addedLater] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const start = project.createdAt ?? '';

    await db.insert(profileStewards).values([
      {
        profileId: project.profileId,
        stewardProfileId: stillPending.profileId,
        createdAt: start,
      },
      {
        profileId: project.profileId,
        stewardProfileId: acceptedLater.profileId,
        createdAt: start,
        acceptedAt: minutesAfter(start, 1),
      },
      {
        profileId: project.profileId,
        stewardProfileId: addedLater.profileId,
        createdAt: minutesAfter(start, 2),
        acceptedAt: minutesAfter(start, 2),
      },
    ]);

    const caller = await callerFor(steward.admin);
    const { items } = await caller.projects.listHistory({
      projectId: project.id,
      limit: 100,
    });

    expect(
      items.map(({ type, profile }) => ({ type, profileId: profile?.id })),
    ).toEqual([
      { type: 'steward_joined', profileId: addedLater.profileId },
      { type: 'steward_joined', profileId: acceptedLater.profileId },
      expect.objectContaining({ type: 'steward_added' }),
      expect.objectContaining({ type: 'steward_added' }),
      expect.objectContaining({ type: 'created' }),
    ]);
    expect(
      items
        .filter(({ type }) => type === 'steward_added')
        .map(({ profile }) => profile?.id)
        .sort(),
    ).toEqual([stillPending.profileId, acceptedLater.profileId].sort());
  });

  it('keeps the ask and join of a removed steward and adds its removal, but adds none for a declined ask', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [removed, declined] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const stewardCaller = await callerFor(steward.admin);
    await stewardCaller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: [removed.profileId, declined.profileId],
    });
    await (
      await callerFor(removed.admin)
    ).projects.acceptStewardships({
      projectId: project.id,
      stewardProfileIds: [removed.profileId],
    });
    await (
      await callerFor(declined.admin)
    ).projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [declined.profileId],
    });
    await stewardCaller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [removed.profileId],
    });

    const eventsFor = async (user: User) => {
      const caller = await callerFor(user);
      const { items } = await caller.projects.listHistory({
        projectId: project.id,
        limit: 100,
      });
      return items.map(({ type, profile }) => ({
        type,
        profileId: profile?.id,
      }));
    };

    expect(await eventsFor(steward.admin)).toEqual([
      { type: 'steward_removed', profileId: removed.profileId },
      { type: 'steward_joined', profileId: removed.profileId },
      expect.objectContaining({ type: 'steward_added' }),
      expect.objectContaining({ type: 'steward_added' }),
      expect.objectContaining({ type: 'created' }),
    ]);
    expect(await eventsFor(await testData.createUser())).toEqual([
      { type: 'steward_removed', profileId: removed.profileId },
      { type: 'steward_joined', profileId: removed.profileId },
      { type: 'steward_added', profileId: removed.profileId },
      expect.objectContaining({ type: 'created' }),
    ]);
  });

  it('shows an ask that is not accepted yet to project Admins only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });

    const hasPendingAsk = async (user: User) => {
      const caller = await callerFor(user);
      const { items } = await caller.projects.listHistory({
        projectId: project.id,
      });
      return items.some(
        ({ type, profile }) =>
          type === 'steward_added' && profile?.id === pending.profileId,
      );
    };

    expect(await hasPendingAsk(steward.admin)).toBe(true);
    expect(await hasPendingAsk(steward.member)).toBe(false);
    expect(await hasPendingAsk(pending.admin)).toBe(false);
    expect(await hasPendingAsk(await testData.createUser())).toBe(false);
  });

  it('gives an archive its reason, and hides a flagged reason from all but project Admins', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const stewardCaller = await callerFor(steward.admin);
    const reason = await stewardCaller.posts.createPost({
      content: 'Funding ended.',
      profileId: project.profileId,
    });
    await stewardCaller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });

    const archiveNote = async (user: User) => {
      const caller = await callerFor(user);
      const { items } = await caller.projects.listHistory({
        projectId: project.id,
      });
      return items.find(({ type }) => type === 'archived')?.note;
    };
    const reader = await testData.createUser();

    expect(await archiveNote(reader)).toBe('Funding ended.');

    onTestFinished(async () => {
      await db
        .delete(moderationFlags)
        .where(eq(moderationFlags.itemId, reason.id));
    });
    await db.insert(moderationFlags).values({
      itemType: 'post',
      itemId: reason.id,
      status: ModerationFlagStatus.FLAGGED,
      source: ModerationSource.AUTOMATED,
      reason: 'integration-test verdict',
    });

    expect(await archiveNote(reader)).toBeNull();
    expect(await archiveNote(steward.admin)).toBe('Funding ended.');

    await db.delete(posts).where(eq(posts.id, reason.id));

    expect(await archiveNote(steward.admin)).toBeNull();
  });

  it('names who created the project, and no one when that is not known', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);
    const createdBy = async () => {
      const { items } = await caller.projects.listHistory({
        projectId: project.id,
      });
      return items.find(({ type }) => type === 'created')?.profile?.id ?? null;
    };

    expect(await createdBy()).toBe(await getCurrentProfileId(steward.admin.id));

    await db
      .update(projects)
      .set({ createdByProfileId: null })
      .where(eq(projects.id, project.id));

    expect(await createdBy()).toBeNull();
  });

  it('names the stewards linked and accepted at creation on the created event, removed ones too, until their rows are gone', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [coCreator, acceptedLater] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    const start = project.createdAt ?? '';

    await db.insert(profileStewards).values([
      {
        profileId: project.profileId,
        stewardProfileId: coCreator.profileId,
        createdAt: start,
        acceptedAt: start,
      },
      {
        profileId: project.profileId,
        stewardProfileId: acceptedLater.profileId,
        createdAt: start,
        acceptedAt: minutesAfter(start, 1),
      },
    ]);

    const reader = await callerFor(await testData.createUser());
    const createdEvent = async () => {
      const { items } = await reader.projects.listHistory({
        projectId: project.id,
        limit: 100,
      });
      return items.find(({ type }) => type === 'created');
    };
    // A deleted organization takes its links with it.
    const deleteLink = (stewardProfileId: string) =>
      db
        .delete(profileStewards)
        .where(
          and(
            eq(profileStewards.profileId, project.profileId),
            eq(profileStewards.stewardProfileId, stewardProfileId),
          ),
        );

    const created = await createdEvent();
    expect(created?.stewards.map(({ id }) => id).sort()).toEqual(
      [steward.profileId, coCreator.profileId].sort(),
    );
    expect(created?.stewards[0]).toMatchObject({
      name: expect.any(String),
      slug: expect.any(String),
      type: 'org',
    });

    await db
      .update(profileStewards)
      .set({ deletedAt: minutesAfter(start, 2) })
      .where(
        and(
          eq(profileStewards.profileId, project.profileId),
          eq(profileStewards.stewardProfileId, coCreator.profileId),
        ),
      );
    expect((await createdEvent())?.stewards.map(({ id }) => id).sort()).toEqual(
      [steward.profileId, coCreator.profileId].sort(),
    );

    await deleteLink(steward.profileId);
    expect((await createdEvent())?.stewards.map(({ id }) => id)).toEqual([
      coCreator.profileId,
    ]);

    await deleteLink(coCreator.profileId);
    const withoutStewards = await createdEvent();
    expect(withoutStewards?.stewards).toEqual([]);
    expect(withoutStewards?.profile?.id).toBe(
      await getCurrentProfileId(steward.admin.id),
    );
  });

  it('lets any network caller read it, and returns 404 for an unknown project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const outsider = await callerFor(await testData.createUser());

    const { items } = await outsider.projects.listHistory({
      projectId: project.id,
    });
    expect(items.map(({ type }) => type)).toContain('created');

    await expect(
      outsider.projects.listHistory({ projectId: randomUUID() }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });
});
