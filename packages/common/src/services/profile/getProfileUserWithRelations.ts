import { db, eq } from '@op/db/client';
import {
  type AccessRole,
  type ObjectsInStorage,
  type Profile,
  type ProfileUser,
  profileUsers,
} from '@op/db/schema';

/**
 * Type for profile user query result with relations.
 */
export type ProfileUserQueryResult = ProfileUser & {
  serviceUser: {
    profile: (Profile & { avatarImage: ObjectsInStorage | null }) | null;
  } | null;
  roles: Array<{
    accessRole: AccessRole;
  }>;
};

type ProfileWithAvatar = Profile & { avatarImage: ObjectsInStorage | null };

/**
 * Return type for getProfileUserWithRelations.
 */
export type ProfileUserWithRelations = ProfileUser & {
  profile: ProfileWithAvatar | null;
  roles: AccessRole[];
};

export const toProfileUserWithRelations = (
  result: ProfileUserQueryResult,
): ProfileUserWithRelations => {
  const { serviceUser, roles, ...baseProfileUser } = result;
  // An anonymous membership row shows only its own pseudonym. Resolving the
  // account's profile here would hand the real name, bio and avatar to the
  // member listing.
  const userProfile = baseProfileUser.isAnonymous
    ? null
    : (serviceUser?.profile ?? null);

  return {
    ...baseProfileUser,
    name: userProfile?.name || baseProfileUser.name,
    about: userProfile?.bio || baseProfileUser.about,
    profile: userProfile,
    roles: roles.map((roleJunction) => roleJunction.accessRole),
  };
};

/**
 * Fetch a single profile user with full relations.
 * Returns the same shape as items from listProfileUsers.
 */
export const getProfileUserWithRelations = async (
  profileUserId: string,
): Promise<ProfileUserWithRelations | null> => {
  const profileUser = await db._query.profileUsers.findFirst({
    where: eq(profileUsers.id, profileUserId),
    with: {
      serviceUser: {
        with: {
          profile: {
            with: {
              avatarImage: true,
            },
          },
        },
      },
      roles: {
        with: {
          accessRole: true,
        },
      },
    },
  });

  if (!profileUser) {
    return null;
  }

  return toProfileUserWithRelations(profileUser as ProfileUserQueryResult);
};
