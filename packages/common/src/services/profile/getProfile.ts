import { aliasedTable, and, db, eq, ne } from '@op/db/client';
import { EntityType, authUsers, profiles, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { z } from 'zod';

import { NotFoundError } from '../../utils';

export interface GetProfileParams {
  slug: string;
  user?: User;
}

const profileResultSchema = z.object({
  id: z.string(),
  type: z.enum([
    EntityType.INDIVIDUAL,
    EntityType.ORG,
    EntityType.PROPOSAL,
    EntityType.DECISION,
  ]),
  name: z.string(),
  slug: z.string(),
  isAnonymous: z.boolean(),
  bio: z.string().nullable(),
  mission: z.string().nullable(),
  email: z.string().nullable(),
  website: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  avatarImage: z
    .object({
      id: z.string(),
      name: z.string().nullable(),
      metadata: z.any(),
    })
    .nullable(),
  headerImage: z
    .object({
      id: z.string(),
      name: z.string().nullable(),
      metadata: z.any(),
    })
    .nullable(),
  individual: z.object({ pronouns: z.string().nullable() }).nullable(),
});

export type ProfileResult = z.infer<typeof profileResultSchema>;

export const getProfile = async ({ slug, user }: GetProfileParams) => {
  const profile = await db._query.profiles.findFirst({
    // Phases have no page of their own.
    where: and(eq(profiles.slug, slug), ne(profiles.type, EntityType.PHASE)),
    with: {
      avatarImage: true,
      headerImage: true,
      individual: { columns: { pronouns: true } },
    },
  });

  if (!profile) {
    throw new NotFoundError('Profile', slug);
  }

  const isAnonymous = await hasUnclaimedAccount(profile.id);
  if (isAnonymous && !(await isOwnProfile(profile.id, user))) {
    throw new NotFoundError('Profile', slug);
  }

  return profileResultSchema.parse({ ...profile, isAnonymous });
};

const hasUnclaimedAccount = async (profileId: string): Promise<boolean> => {
  const authAccounts = aliasedTable(authUsers, 'authAccounts');
  const [account] = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(authAccounts, eq(authAccounts.id, users.authUserId))
    .where(
      and(eq(users.profileId, profileId), eq(authAccounts.isAnonymous, true)),
    )
    .limit(1);
  return Boolean(account);
};

const isOwnProfile = async (
  profileId: string,
  user: User | undefined,
): Promise<boolean> => {
  if (!user) {
    return false;
  }
  const owner = await db._query.users.findFirst({
    where: eq(users.authUserId, user.id),
    columns: { profileId: true },
  });
  return owner?.profileId === profileId;
};
