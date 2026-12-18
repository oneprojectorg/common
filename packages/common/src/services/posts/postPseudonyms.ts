import { and, db, eq, inArray } from '@op/db/client';
import {
  posts,
  postsToProfiles,
  processInstances,
  processPseudonyms,
  proposals,
  users,
} from '@op/db/schema';

import { REDACTED_AUTHOR_FIELDS } from '../decision/proposalAuthor';
import { pseudonymousProfileId } from '../decision/pseudonymousProfileId';

type ScopedPost = { id: string; rootProfileId?: string | null };

type PostWithIdentities = ScopedPost & {
  profileId?: string | null;
  profile?: { id: string } | null;
  likeUsers?: Array<{ id: string; name: string }>;
  reactions?: Array<{ profileId: string }> | null;
  childPosts?: PostWithIdentities[] | null;
  parentPost?: PostWithIdentities | null;
};

export const pseudonymKey = (scopeProfileId: string, profileId: string) =>
  `${scopeProfileId}:${profileId}`;

async function getPostPseudonymScopes(
  scopedPosts: ScopedPost[],
): Promise<Map<string, string[]>> {
  const scopes = new Map<string, string[]>();
  const legacyIds: string[] = [];
  for (const post of scopedPosts) {
    if (post.rootProfileId) {
      scopes.set(post.id, [post.rootProfileId]);
    } else {
      legacyIds.push(post.id);
    }
  }
  if (legacyIds.length === 0) {
    return scopes;
  }

  const links = await db
    .select({
      postId: postsToProfiles.postId,
      linkedProfileId: postsToProfiles.profileId,
      instanceProfileId: processInstances.profileId,
    })
    .from(postsToProfiles)
    .leftJoin(proposals, eq(proposals.profileId, postsToProfiles.profileId))
    .leftJoin(
      processInstances,
      eq(processInstances.id, proposals.processInstanceId),
    )
    .where(inArray(postsToProfiles.postId, legacyIds));

  for (const link of links) {
    const current = scopes.get(link.postId) ?? [];
    current.push(link.linkedProfileId);
    if (link.instanceProfileId) {
      current.push(link.instanceProfileId);
    }
    scopes.set(link.postId, current);
  }
  return scopes;
}

export async function getPseudonymNumbers(
  scopeProfileIds: string[],
  profileIds: string[],
): Promise<Map<string, number>> {
  const numbers = new Map<string, number>();
  if (scopeProfileIds.length === 0 || profileIds.length === 0) {
    return numbers;
  }

  const rows = await db
    .select({
      scopeProfileId: processPseudonyms.profileId,
      profileId: users.profileId,
      number: processPseudonyms.number,
    })
    .from(processPseudonyms)
    .innerJoin(users, eq(users.authUserId, processPseudonyms.authUserId))
    .where(
      and(
        inArray(processPseudonyms.profileId, [...new Set(scopeProfileIds)]),
        inArray(users.profileId, [...new Set(profileIds)]),
        eq(processPseudonyms.isAnonymous, true),
      ),
    );

  for (const row of rows) {
    if (row.profileId) {
      numbers.set(pseudonymKey(row.scopeProfileId, row.profileId), row.number);
    }
  }
  return numbers;
}

const findNumber = (
  numbers: Map<string, number>,
  scopes: string[],
  profileId: string | null | undefined,
): { scopeProfileId: string; participantNumber: number } | null => {
  if (!profileId) {
    return null;
  }
  for (const scopeProfileId of scopes) {
    const participantNumber = numbers.get(
      pseudonymKey(scopeProfileId, profileId),
    );
    if (participantNumber !== undefined) {
      return { scopeProfileId, participantNumber };
    }
  }
  return null;
};

const collectPosts = (
  post: PostWithIdentities,
  into: PostWithIdentities[],
): void => {
  into.push(post);
  for (const child of post.childPosts ?? []) {
    collectPosts(child, into);
  }
  if (post.parentPost) {
    collectPosts(post.parentPost, into);
  }
};

export type PostPseudonyms = {
  scopes: Map<string, string[]>;
  numbers: Map<string, number>;
};

export async function loadPostPseudonyms(
  postsToRead: PostWithIdentities[],
): Promise<PostPseudonyms> {
  const all: PostWithIdentities[] = [];
  for (const post of postsToRead) {
    collectPosts(post, all);
  }

  const scopes = await getPostPseudonymScopes(all);
  const profileIds = all.flatMap((post) => [
    ...(post.profile ? [post.profile.id] : []),
    ...(post.profileId ? [post.profileId] : []),
    ...(post.likeUsers ?? []).map((liker) => liker.id),
    ...(post.reactions ?? []).map((reaction) => reaction.profileId),
  ]);
  const numbers = await getPseudonymNumbers(
    [...scopes.values()].flat(),
    profileIds,
  );
  return { scopes, numbers };
}

export async function redactPostPseudonyms<T extends PostWithIdentities>(
  postsToRedact: T[],
  viewerProfileId: string | undefined,
  loaded?: PostPseudonyms,
): Promise<T[]> {
  const { scopes, numbers } =
    loaded ?? (await loadPostPseudonyms(postsToRedact));

  const shownId = (
    realId: string,
    pseudonym: { scopeProfileId: string; participantNumber: number },
  ): string =>
    realId === viewerProfileId
      ? realId
      : pseudonymousProfileId(
          pseudonym.scopeProfileId,
          pseudonym.participantNumber,
        );

  type Pseudonym = { scopeProfileId: string; participantNumber: number };

  const authorFields = (post: PostWithIdentities, author: Pseudonym | null) => {
    if (!author) {
      return post.profile
        ? { profile: { ...post.profile, participantNumber: null } }
        : {};
    }
    return {
      ...(post.profileId ? { profileId: shownId(post.profileId, author) } : {}),
      ...(post.profile
        ? {
            profile: {
              ...post.profile,
              ...REDACTED_AUTHOR_FIELDS,
              name: '',
              headerImage: null,
              individual: null,
              id: shownId(post.profile.id, author),
              participantNumber: author.participantNumber,
            },
          }
        : {}),
    };
  };

  const likerFields = (post: PostWithIdentities, postScopes: string[]) =>
    post.likeUsers
      ? {
          likeUsers: post.likeUsers.map((liker) => {
            const pseudonym = findNumber(numbers, postScopes, liker.id);
            return pseudonym
              ? {
                  ...liker,
                  id: shownId(liker.id, pseudonym),
                  name: '',
                  participantNumber: pseudonym.participantNumber,
                }
              : { ...liker, participantNumber: null };
          }),
        }
      : {};

  const redact = <P extends PostWithIdentities>(post: P): P => {
    const postScopes = scopes.get(post.id) ?? [];
    const author = findNumber(
      numbers,
      postScopes,
      post.profile?.id ?? post.profileId,
    );

    return Object.assign(
      {},
      post,
      authorFields(post, author),
      likerFields(post, postScopes),
      post.childPosts
        ? { childPosts: post.childPosts.map((child) => redact(child)) }
        : {},
      post.parentPost ? { parentPost: redact(post.parentPost) } : {},
    );
  };

  return postsToRedact.map((post) => redact(post));
}

export async function getPostAuthorPseudonyms(
  postIds: string[],
): Promise<Map<string, number>> {
  const authorNumbers = new Map<string, number>();
  if (postIds.length === 0) {
    return authorNumbers;
  }

  const rows = await db
    .select({
      id: posts.id,
      rootProfileId: posts.rootProfileId,
      profileId: posts.profileId,
    })
    .from(posts)
    .where(inArray(posts.id, [...new Set(postIds)]));
  const scopes = await getPostPseudonymScopes(rows);
  const numbers = await getPseudonymNumbers(
    [...scopes.values()].flat(),
    rows.flatMap((row) => (row.profileId ? [row.profileId] : [])),
  );

  for (const row of rows) {
    const pseudonym = findNumber(
      numbers,
      scopes.get(row.id) ?? [],
      row.profileId,
    );
    if (pseudonym) {
      authorNumbers.set(row.id, pseudonym.participantNumber);
    }
  }
  return authorNumbers;
}
