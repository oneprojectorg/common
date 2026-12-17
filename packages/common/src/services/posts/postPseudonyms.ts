import { and, db, eq, inArray } from '@op/db/client';
import {
  posts,
  postsToProfiles,
  processInstances,
  processPseudonyms,
  proposals,
  users,
} from '@op/db/schema';
import { createHash } from 'node:crypto';

import { REDACTED_AUTHOR_FIELDS } from '../decision/proposalAuthor';

type ScopedPost = { id: string; rootProfileId?: string | null };

type PostWithIdentities = ScopedPost & {
  profileId?: string | null;
  profile?: { id: string } | null;
  likeUsers?: Array<{ id: string; name: string }>;
  childPosts?: PostWithIdentities[] | null;
  parentPost?: PostWithIdentities | null;
};

const pseudonymKey = (scopeProfileId: string, profileId: string) =>
  `${scopeProfileId}:${profileId}`;

export const pseudonymousProfileId = (
  scopeProfileId: string,
  participantNumber: number,
): string => {
  const hex = createHash('sha256')
    .update(`pseudonym:${scopeProfileId}:${participantNumber}`)
    .digest('hex');
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
};

export async function getPostPseudonymScopes(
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

async function getPseudonymNumbers(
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

export async function redactPostPseudonyms<T extends PostWithIdentities>(
  postsToRedact: T[],
  viewerProfileId: string | undefined,
): Promise<T[]> {
  const all: PostWithIdentities[] = [];
  for (const post of postsToRedact) {
    collectPosts(post, all);
  }

  const scopes = await getPostPseudonymScopes(all);
  const scopeIds = [...scopes.values()].flat();
  const profileIds = all.flatMap((post) => [
    ...(post.profile ? [post.profile.id] : []),
    ...(post.profileId ? [post.profileId] : []),
    ...(post.likeUsers ?? []).map((liker) => liker.id),
  ]);
  const numbers = await getPseudonymNumbers(scopeIds, profileIds);

  const shownId = (
    realId: string,
    pseudonym: { scopeProfileId: string; participantNumber: number },
  ) =>
    realId === viewerProfileId
      ? realId
      : pseudonymousProfileId(
          pseudonym.scopeProfileId,
          pseudonym.participantNumber,
        );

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
      author && post.profileId
        ? { profileId: shownId(post.profileId, author) }
        : {},
      post.profile
        ? {
            profile: author
              ? {
                  ...post.profile,
                  ...REDACTED_AUTHOR_FIELDS,
                  name: '',
                  headerImage: null,
                  individual: null,
                  id: shownId(post.profile.id, author),
                  participantNumber: author.participantNumber,
                }
              : { ...post.profile, participantNumber: null },
          }
        : {},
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
        : {},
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
