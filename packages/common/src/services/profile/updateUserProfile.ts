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
import { withUniqueProfileSlug } from './utils';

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

export const updateUserProfile = async ({
  input,
  user,
  db: dbClient = db, // Use provided db or fall back to imported client
}: UpdateUserProfileParams) => {
  const { name, bio, title, pronouns, username, email, website, focusAreas } =
    input;

  // Get the current user to check if they have a profile
  const currentUser = await dbClient._query.users.findFirst({
    where: eq(users.authUserId, user.id),
    with: {
      profile: true,
    },
  });

  if (!currentUser) {
    throw new Error('User not found');
  }

  // Prepare profile data
  const profileData: Partial<typeof profiles.$inferInsert> = {};
  if (name !== undefined) profileData.name = name;
  if (bio !== undefined) profileData.bio = textOrNull(bio);
  if (email !== undefined) profileData.email = email;
  if (website !== undefined) profileData.website = website;

  // Prepare user data (username and title stay in users table)
  const userData: Partial<typeof users.$inferInsert> = {};
  if (username !== undefined) userData.username = username;
  if (title !== undefined) userData.title = textOrNull(title);

  // Check if user already has a profile
  if (currentUser.profile && 'id' in currentUser.profile) {
    // Update existing profile
    if (Object.keys(profileData).length > 0) {
      await dbClient
        .update(profiles)
        .set(profileData)
        .where(eq(profiles.id, currentUser.profile.id));
    }
  } else {
    // Create new profile for user
    if (Object.keys(profileData).length > 0) {
      await withUniqueProfileSlug({
        name: name || currentUser.name || 'Unnamed User',
        db: dbClient,
        write: async ({ slug, tx }) => {
          const [profile] = await tx
            .insert(profiles)
            .values({
              type: EntityType.INDIVIDUAL,
              name: name || currentUser.name || 'Unnamed User',
              slug,
              bio: textOrNull(bio),
              email,
              website,
            })
            .returning();

          if (!profile) {
            throw new Error('Failed to create profile');
          }

          // Link in the same transaction, or a crash strands the profile.
          await tx
            .update(users)
            .set({ currentProfileId: profile.id, profileId: profile.id })
            .where(eq(users.authUserId, user.id));

          return profile;
        },
      });
    }
  }

  // Update user table fields (username, title)
  if (Object.keys(userData).length > 0) {
    await dbClient
      .update(users)
      .set(userData)
      .where(eq(users.authUserId, user.id));
  }

  // Handle focus areas and pronouns if provided
  if (focusAreas !== undefined || pronouns !== undefined) {
    // TODO: optimize this
    // First, ensure the user has an individual record
    const updatedCurrentUser = await dbClient._query.users.findFirst({
      where: eq(users.authUserId, user.id),
      with: {
        profile: true,
      },
    });

    // The legacy _query relation types the profile loosely; `in` narrows it.
    if (updatedCurrentUser?.profile && 'id' in updatedCurrentUser.profile) {
      // Check if individual record exists
      let individualRecord = await dbClient._query.individuals.findFirst({
        where: eq(individuals.profileId, updatedCurrentUser.profile.id),
      });

      // Create individual record if it doesn't exist
      if (!individualRecord) {
        const [newIndividual] = await dbClient
          .insert(individuals)
          .values({
            profileId: updatedCurrentUser.profile.id,
          })
          .returning();

        if (newIndividual) {
          individualRecord = newIndividual;
        }
      }

      if (individualRecord) {
        // Update focus areas in transaction
        await dbClient.transaction(async (tx) => {
          // Remove existing focus areas
          await tx
            .delete(individualsTerms)
            .where(eq(individualsTerms.individualId, individualRecord.id));

          // Add new focus areas
          if (focusAreas && focusAreas.length > 0) {
            await Promise.all(
              focusAreas.map((term) =>
                tx
                  .insert(individualsTerms)
                  .values({
                    individualId: individualRecord.id,
                    taxonomyTermId: term.id,
                  })
                  .onConflictDoNothing(),
              ),
            );
          }
        });

        // Add pronouns
        if (pronouns !== undefined) {
          await dbClient
            .update(individuals)
            .set({ pronouns: pronouns || null })
            .where(eq(individuals.id, individualRecord.id));
        }
      }
    }
  }

  // Return the updated user with all relations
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

  if (updatedUser.profileId) {
    await invalidateProfileCaches({ profileId: updatedUser.profileId });
  } else {
    await invalidate({ type: 'user', params: [user.id] });
  }

  return updatedUser;
};
