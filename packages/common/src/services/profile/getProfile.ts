import { aliasedTable, and, db, eq, ne, sql } from '@op/db/client';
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

  const { isAnonymous, isOwn } = await getAccountOwnership(profile.id, user);
  if (isAnonymous && !isOwn) {
    throw new NotFoundError('Profile', slug);
  }

  return profileResultSchema.parse({ ...profile, isAnonymous });
};

const getAccountOwnership = async (
  profileId: string,
  user: User | undefined,
): Promise<{ isAnonymous: boolean; isOwn: boolean }> => {
  const authAccounts = aliasedTable(authUsers, 'authAccounts');
  const [ownership] = await db
    .select({
      isAnonymous: sql<boolean>`coalesce(bool_or(${authAccounts.isAnonymous}), false)`,
      isOwn: user
        ? sql<boolean>`coalesce(bool_or(${users.authUserId} = ${user.id}), false)`
        : sql<boolean>`false`,
    })
    .from(users)
    .innerJoin(authAccounts, eq(authAccounts.id, users.authUserId))
    .where(eq(users.profileId, profileId));
  return {
    isAnonymous: ownership?.isAnonymous ?? false,
    isOwn: ownership?.isOwn ?? false,
  };
};
