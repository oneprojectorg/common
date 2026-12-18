import { invalidate } from '@op/cache';
import { db, eq } from '@op/db/client';
import {
  EntityType,
  individuals,
  individualsTerms,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

import { invalidateProfileCaches } from './invalidateProfileCaches';
import { generateUniqueProfileSlug } from './utils';

const textOrNull = (value: string | null | undefined): string | null =>
  value?.trim() || null;

export interface UpdateUserProfileInput {
  name?: string;
  bio?: string | null;
  title?: string | null;
  pronouns?: string;
  username?: string;
  email?: string;
  website?: string;
  focusAreas?: Array<{ id: string; label: string }>;
}

export interface UpdateUserProfileParams {
  input: UpdateUserProfileInput;
  user: User;
  db?: typeof db; // Make db optional since we can use the imported client
}

type DbClient = typeof db;

export const updateUserProfile = async ({
  input,
  user,
  db: dbClient = db, // Use provided db or fall back to imported client
}: UpdateUserProfileParams) => {
  const currentUser = await dbClient.query.users.findFirst({
    where: { authUserId: user.id },
    columns: { name: true },
    with: { profile: { columns: { id: true } } },
  });

  if (!currentUser) {
    throw new Error('User not found');
  }

  const profileId = await applyProfilePatch({
    dbClient,
    authUserId: user.id,
    existingProfileId: currentUser.profile?.id ?? null,
    fallbackName: currentUser.name,
    input,
  });

  const userPatch = buildUserPatch(input);
  if (Object.keys(userPatch).length > 0) {
    await dbClient
      .update(users)
      .set(userPatch)
      .where(eq(users.authUserId, user.id));
  }

  if (
    profileId &&
    (input.focusAreas !== undefined || input.pronouns !== undefined)
  ) {
    await syncIndividualDetails({
      dbClient,
      profileId,
      focusAreas: input.focusAreas,
      pronouns: input.pronouns,
    });
  }

  const updatedUser = await loadUpdatedUser(dbClient, user.id);
  await invalidateAfterUpdate(updatedUser.profileId, user.id);
  return updatedUser;
};

const loadUpdatedUser = async (dbClient: DbClient, authUserId: string) => {
  const updatedUser = await dbClient._query.users.findFirst({
    where: eq(users.authUserId, authUserId),
    with: {
      avatarImage: true,
      organizationUsers: {
        with: {
          organization: {
            with: {
              profile: {
                with: {
                  avatarImage: true,
                },
              },
            },
          },
        },
      },
      currentOrganization: {
        with: {
          profile: {
            with: {
              avatarImage: true,
            },
          },
        },
      },
      currentProfile: {
        with: {
          avatarImage: true,
        },
      },
      profile: {
        with: {
          avatarImage: true,
          individual: { columns: { pronouns: true } },
        },
      },
    },
  });

  if (!updatedUser) {
    throw new Error('User not found after update');
  }
  return updatedUser;
};

const invalidateAfterUpdate = async (
  profileId: string | null,
  authUserId: string,
) => {
  if (profileId) {
    await invalidateProfileCaches({ profileId });
  } else {
    await invalidate({ type: 'user', params: [authUserId] });
  }
};

const buildProfilePatch = (
  input: UpdateUserProfileInput,
): Partial<typeof profiles.$inferInsert> => {
  const patch: Partial<typeof profiles.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.bio !== undefined) patch.bio = textOrNull(input.bio);
  if (input.email !== undefined) patch.email = input.email;
  if (input.website !== undefined) patch.website = input.website;
  return patch;
};

const buildUserPatch = (
  input: UpdateUserProfileInput,
): Partial<typeof users.$inferInsert> => {
  const patch: Partial<typeof users.$inferInsert> = {};
  if (input.username !== undefined) patch.username = input.username;
  if (input.title !== undefined) patch.title = textOrNull(input.title);
  return patch;
};

const applyProfilePatch = async ({
  dbClient,
  authUserId,
  existingProfileId,
  fallbackName,
  input,
}: {
  dbClient: DbClient;
  authUserId: string;
  existingProfileId: string | null;
  fallbackName: string | null;
  input: UpdateUserProfileInput;
}): Promise<string | null> => {
  const patch = buildProfilePatch(input);
  if (Object.keys(patch).length === 0) {
    return existingProfileId;
  }

  if (existingProfileId) {
    await dbClient
      .update(profiles)
      .set(patch)
      .where(eq(profiles.id, existingProfileId));
    return existingProfileId;
  }

  const name = input.name || fallbackName || 'Unnamed User';
  const slug = await generateUniqueProfileSlug({ name });
  return dbClient.transaction(async (tx) => {
    const [newProfile] = await tx
      .insert(profiles)
      .values({
        type: EntityType.INDIVIDUAL,
        name,
        slug,
        bio: textOrNull(input.bio),
        email: input.email,
        website: input.website,
      })
      .returning({ id: profiles.id });

    if (!newProfile) {
      throw new Error('Failed to create profile');
    }

    await tx
      .update(users)
      .set({ currentProfileId: newProfile.id, profileId: newProfile.id })
      .where(eq(users.authUserId, authUserId));
    return newProfile.id;
  });
};

const ensureIndividual = async ({
  dbClient,
  profileId,
}: {
  dbClient: DbClient;
  profileId: string;
}): Promise<{ id: string } | null> => {
  const existing = await dbClient._query.individuals.findFirst({
    where: eq(individuals.profileId, profileId),
  });
  if (existing) {
    return existing;
  }

  const [created] = await dbClient
    .insert(individuals)
    .values({ profileId })
    .returning();
  return created ?? null;
};

const replaceFocusAreas = async ({
  dbClient,
  individualId,
  focusAreas,
}: {
  dbClient: DbClient;
  individualId: string;
  focusAreas: UpdateUserProfileInput['focusAreas'];
}): Promise<void> => {
  await dbClient.transaction(async (tx) => {
    await tx
      .delete(individualsTerms)
      .where(eq(individualsTerms.individualId, individualId));

    if (!focusAreas || focusAreas.length === 0) {
      return;
    }
    await Promise.all(
      focusAreas.map((term) =>
        tx
          .insert(individualsTerms)
          .values({
            individualId,
            taxonomyTermId: term.id,
          })
          .onConflictDoNothing(),
      ),
    );
  });
};

const syncIndividualDetails = async ({
  dbClient,
  profileId,
  focusAreas,
  pronouns,
}: {
  dbClient: DbClient;
  profileId: string;
  focusAreas: UpdateUserProfileInput['focusAreas'];
  pronouns: string | undefined;
}): Promise<void> => {
  const individualRecord = await ensureIndividual({ dbClient, profileId });
  if (!individualRecord) {
    return;
  }

  if (focusAreas !== undefined) {
    await replaceFocusAreas({
      dbClient,
      individualId: individualRecord.id,
      focusAreas,
    });
  }

  if (pronouns !== undefined) {
    await dbClient
      .update(individuals)
      .set({ pronouns: pronouns || null })
      .where(eq(individuals.id, individualRecord.id));
  }
};
