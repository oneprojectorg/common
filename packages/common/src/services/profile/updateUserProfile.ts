import { db, eq } from '@op/db/client';
import {
  EntityType,
  individuals,
  individualsTerms,
  profiles,
  users,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';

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
  const currentUser = await dbClient._query.users.findFirst({
    where: eq(users.authUserId, user.id),
    with: {
      profile: true,
    },
  });

  if (!currentUser) {
    throw new Error('User not found');
  }

  // The v1 relation types `profile` as an object-or-array union with loose keys.
  const currentProfile = Array.isArray(currentUser.profile)
    ? currentUser.profile[0]
    : currentUser.profile;
  const existingProfileId =
    currentProfile && 'id' in currentProfile ? currentProfile.id : null;

  await applyProfilePatch({
    dbClient,
    authUserId: user.id,
    existingProfileId,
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

  if (input.focusAreas !== undefined || input.pronouns !== undefined) {
    await syncIndividualDetails({
      dbClient,
      authUserId: user.id,
      focusAreas: input.focusAreas,
      pronouns: input.pronouns,
    });
  }

  const updatedUser = await dbClient._query.users.findFirst({
    where: eq(users.authUserId, user.id),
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

// Only the keys present on the input land in the patch, so a partial update
// never clears columns the caller did not send.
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

// Username and title live in the users table.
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
}): Promise<void> => {
  const patch = buildProfilePatch(input);
  if (Object.keys(patch).length === 0) {
    return;
  }

  if (existingProfileId) {
    await dbClient
      .update(profiles)
      .set(patch)
      .where(eq(profiles.id, existingProfileId));
    return;
  }

  const name = input.name || fallbackName || 'Unnamed User';
  const slug = await generateUniqueProfileSlug({ name });
  const [newProfile] = await dbClient
    .insert(profiles)
    .values({
      type: EntityType.INDIVIDUAL,
      name,
      slug,
      bio: textOrNull(input.bio),
      email: input.email,
      website: input.website,
    })
    .returning();

  if (!newProfile) {
    throw new Error('Failed to create profile');
  }

  await dbClient
    .update(users)
    .set({ currentProfileId: newProfile.id, profileId: newProfile.id })
    .where(eq(users.authUserId, authUserId));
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

// Replaces the stored focus areas with the given set, even when the set is
// absent: a sync that carries only pronouns still clears them today. Keep that
// contract in mind before reusing this outside updateUserProfile.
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
  authUserId,
  focusAreas,
  pronouns,
}: {
  dbClient: DbClient;
  authUserId: string;
  focusAreas: UpdateUserProfileInput['focusAreas'];
  pronouns: string | undefined;
}): Promise<void> => {
  // Re-read the user: applyProfilePatch may have just created the profile.
  const refreshedUser = await dbClient._query.users.findFirst({
    where: eq(users.authUserId, authUserId),
    with: {
      profile: true,
    },
  });
  const profile = refreshedUser?.profile;
  const profileId = profile && 'id' in profile ? profile.id : null;
  if (!profileId) {
    return;
  }

  const individualRecord = await ensureIndividual({ dbClient, profileId });
  if (!individualRecord) {
    return;
  }

  await replaceFocusAreas({
    dbClient,
    individualId: individualRecord.id,
    focusAreas,
  });

  if (pronouns !== undefined) {
    await dbClient
      .update(individuals)
      .set({ pronouns: pronouns || null })
      .where(eq(individuals.id, individualRecord.id));
  }
};
