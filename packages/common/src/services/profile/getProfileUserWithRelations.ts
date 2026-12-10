import { db, eq } from '@op/db/client';
import {
  type AccessRole,
  type ObjectsInStorage,
  type Profile,
  type ProfileUser,
  profileUsers,
} from '@op/db/schema';

import {
  type MemberWithPseudonym,
  applyMemberPseudonyms,
} from './memberPseudonyms';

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

/**
 * Fetch a single profile user with full relations.
 * Returns the same shape as items from listProfileUsers.
 */
export const getProfileUserWithRelations = async (
  profileUserId: string,
): Promise<MemberWithPseudonym | null> => {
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

  const { serviceUser, roles, ...baseProfileUser } =
    profileUser as ProfileUserQueryResult;
  const userProfile = serviceUser?.profile;

  const [member] = await applyMemberPseudonyms([
    {
      ...baseProfileUser,
      name: userProfile?.name || baseProfileUser.name,
      about: userProfile?.bio || baseProfileUser.about,
      profile: userProfile ?? null,
      roles: roles.map((roleJunction) => roleJunction.accessRole),
    },
  ]);
  return member ?? null;
};
