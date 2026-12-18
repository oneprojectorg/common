import { db } from '@op/db/client';
import {
  type AccessRole,
  type ObjectsInStorage,
  type Profile,
  type ProfileUser,
} from '@op/db/schema';

import {
  type MemberWithPseudonym,
  applyMemberPseudonyms,
} from './memberPseudonyms';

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
type ProfileUserRow = ProfileUser & {
  serviceUser: { profile: ProfileWithAvatar | null } | null;
  roles: Array<{ accessRole: AccessRole }>;
};

/** The member shape listProfileUsers and getProfileUserWithRelations return. */
export const toProfileUserWithRelations = ({
  serviceUser,
  roles,
  ...baseProfileUser
}: ProfileUserRow): ProfileUserWithRelations => {
  const userProfile = serviceUser?.profile;
  return {
    ...baseProfileUser,
    name: userProfile?.name || baseProfileUser.name,
    about: userProfile?.bio || baseProfileUser.about,
    profile: userProfile ?? null,
    roles: roles.map((roleJunction) => roleJunction.accessRole),
  };
};

export const getProfileUserWithRelations = async (
  profileUserId: string,
): Promise<MemberWithPseudonym | null> => {
  const profileUser = await db.query.profileUsers.findFirst({
    where: { id: profileUserId },
    with: {
      serviceUser: { with: { profile: { with: { avatarImage: true } } } },
      roles: { with: { accessRole: true } },
    },
  });

  if (!profileUser) {
    return null;
  }

  const [member] = await applyMemberPseudonyms([
    toProfileUserWithRelations(profileUser),
  ]);
  return member ?? null;
};
