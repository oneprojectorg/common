import { TestProfileUserDataManager, asAuthUser } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  EntityType,
  individuals,
  individualsTerms,
  profiles,
  taxonomies,
  taxonomyTerms,
  users,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { updateUserProfile } from './updateUserProfile';

const seedFocusAreaTerms = async ({
  testId,
  labels,
  onTestFinished,
}: {
  testId: string;
  labels: string[];
  onTestFinished: (fn: () => void | Promise<void>) => void;
}): Promise<Array<{ id: string; label: string }>> => {
  const [taxonomy] = await db
    .insert(taxonomies)
    .values({ name: `focusAreas-${testId}-${randomUUID()}` })
    .returning();
  if (!taxonomy) {
    throw new Error('Failed to seed test taxonomy');
  }
  onTestFinished(async () => {
    await db
      .delete(taxonomyTerms)
      .where(eq(taxonomyTerms.taxonomyId, taxonomy.id));
    await db.delete(taxonomies).where(eq(taxonomies.id, taxonomy.id));
  });

  return Promise.all(
    labels.map(async (label) => {
      const [term] = await db
        .insert(taxonomyTerms)
        .values({
          taxonomyId: taxonomy.id,
          termUri: `focus-areas/${label}-${randomUUID()}`,
          label,
        })
        .returning();
      if (!term) {
        throw new Error('Failed to seed test taxonomy term');
      }
      return { id: term.id, label };
    }),
  );
};

describe.concurrent('updateUserProfile', () => {
  it('updates the existing profile and the users-table fields together', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;

    const name = `Updated ${task.id}`;
    const username = `user-${randomUUID().slice(0, 18)}`;
    const updated = await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: {
        name,
        bio: '  A short bio  ',
        title: 'Organizer',
        username,
        website: 'https://example.org',
      },
    });

    expect(updated.profile).toMatchObject({
      name,
      bio: 'A short bio',
      website: 'https://example.org',
    });
    expect(updated).toMatchObject({ username, title: 'Organizer' });
  });

  it('creates an individual profile when the user has none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;

    await db
      .update(users)
      .set({ profileId: null, currentProfileId: null })
      .where(eq(users.authUserId, member.authUserId));

    const name = `Created ${task.id}`;
    const updated = await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { name },
    });

    const createdProfileId = updated.profile?.id;
    onTestFinished(async () => {
      if (!createdProfileId) return;
      await db
        .update(users)
        .set({ profileId: null, currentProfileId: null })
        .where(eq(users.authUserId, member.authUserId));
      await db.delete(profiles).where(eq(profiles.id, createdProfileId));
    });

    expect(updated.profile).toMatchObject({
      name,
      type: EntityType.INDIVIDUAL,
    });
    expect(updated.profileId).toBe(updated.profile?.id);
    expect(updated.currentProfileId).toBe(updated.profile?.id);
    expect(updated.profile?.slug).toBeTruthy();
  });

  it('replaces focus areas and saves pronouns on the individual record', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;
    const [housing, transit] = await seedFocusAreaTerms({
      testId: task.id,
      labels: ['Housing', 'Transit'],
      onTestFinished,
    });

    const updated = await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: {
        focusAreas: [housing!, transit!],
        pronouns: 'they/them',
      },
    });
    expect(updated.profile?.individual?.pronouns).toBe('they/them');

    const [individualRecord] = await db
      .select()
      .from(individuals)
      .where(eq(individuals.profileId, member.userProfileId));
    expect(individualRecord).toBeDefined();

    const firstTerms = await db
      .select({ taxonomyTermId: individualsTerms.taxonomyTermId })
      .from(individualsTerms)
      .where(eq(individualsTerms.individualId, individualRecord!.id));
    expect(firstTerms.map((t) => t.taxonomyTermId).sort()).toEqual(
      [housing!.id, transit!.id].sort(),
    );

    await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { focusAreas: [transit!] },
    });
    const secondTerms = await db
      .select({ taxonomyTermId: individualsTerms.taxonomyTermId })
      .from(individualsTerms)
      .where(eq(individualsTerms.individualId, individualRecord!.id));
    expect(secondTerms.map((t) => t.taxonomyTermId)).toEqual([transit!.id]);
  });
  it('keeps the focus areas when only the pronouns change', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;
    const [housing, transit] = await seedFocusAreaTerms({
      testId: task.id,
      labels: ['Housing', 'Transit'],
      onTestFinished,
    });
    await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { focusAreas: [housing!, transit!] },
    });

    await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { pronouns: 'she/her' },
    });

    const [individualRecord] = await db
      .select()
      .from(individuals)
      .where(eq(individuals.profileId, member.userProfileId));
    const terms = await db
      .select({ taxonomyTermId: individualsTerms.taxonomyTermId })
      .from(individualsTerms)
      .where(eq(individualsTerms.individualId, individualRecord!.id));
    expect(individualRecord?.pronouns).toBe('she/her');
    expect(terms.map((t) => t.taxonomyTermId).sort()).toEqual(
      [housing!.id, transit!.id].sort(),
    );
  });
  it('clears the focus areas and the pronouns when the update sends them empty', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUsers } = await testData.createProfile({
      type: EntityType.ORG,
    });
    const member = adminUsers[0]!;
    const [housing] = await seedFocusAreaTerms({
      testId: task.id,
      labels: ['Housing'],
      onTestFinished,
    });
    await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { focusAreas: [housing!], pronouns: 'they/them' },
    });

    await updateUserProfile({
      user: asAuthUser(member.authUserId),
      input: { focusAreas: [], pronouns: '' },
    });

    const [individualRecord] = await db
      .select()
      .from(individuals)
      .where(eq(individuals.profileId, member.userProfileId));
    const terms = await db
      .select({ taxonomyTermId: individualsTerms.taxonomyTermId })
      .from(individualsTerms)
      .where(eq(individualsTerms.individualId, individualRecord!.id));
    expect(terms).toEqual([]);
    expect(individualRecord?.pronouns).toBeNull();
  });
});
