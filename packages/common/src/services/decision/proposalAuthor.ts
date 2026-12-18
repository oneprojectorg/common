import { toPseudonymousProfile } from './pseudonymousProfileId';

/**
 * Column picks for the `submittedBy`/`profile` relations on list rows. Wide
 * because the legacy results encoder (`baseProfileEncoder`) needs the whole
 * profile; keeps the generated `search` tsvector out of the lateral joins.
 */
export const proposalProfileColumns = {
  id: true,
  type: true,
  slug: true,
  name: true,
  city: true,
  state: true,
  bio: true,
  mission: true,
  email: true,
  website: true,
} satisfies Record<string, true>;

/**
 * The `submittedBy` branch a proposal card read selects. Shared so a read can't
 * omit the `profileUsers` join: without it `isAnonymousAuthor` sees no rows and
 * every author folds to "not anonymous", which links their profile.
 */
export const proposalAuthorRelation = {
  columns: proposalProfileColumns,
  with: {
    avatarImage: true,
    profileUsers: {
      columns: { authUserId: true },
      with: {
        authUser: { columns: { isAnonymous: true } },
      },
    },
  },
} as const;

export type AuthorProfileUsers =
  | Array<{
      authUserId: string;
      authUser: { isAnonymous: boolean } | null;
    }>
  | null
  | undefined;

export interface AuthorPseudonymIndex extends ReadonlyMap<string, number> {
  readonly instanceProfileId?: string | null;
  readonly viewerAuthUserId?: string | null;
}

export function firstAuthor<T>(author: T | T[] | null | undefined) {
  return Array.isArray(author) ? author[0] : author;
}

export const EMPTY_PSEUDONYMS: AuthorPseudonymIndex = new Map();

export function getAuthorParticipantNumber(
  profileUsers: AuthorProfileUsers,
  pseudonyms: AuthorPseudonymIndex,
): number | null {
  for (const member of profileUsers ?? []) {
    const number = pseudonyms.get(member.authUserId);
    if (number !== undefined) {
      return number;
    }
  }
  return null;
}

export function isAnonymousAuthor(
  profileUsers: AuthorProfileUsers,
  pseudonyms: AuthorPseudonymIndex,
): boolean {
  return (
    Boolean(profileUsers?.some((member) => member.authUser?.isAnonymous)) ||
    getAuthorParticipantNumber(profileUsers, pseudonyms) !== null
  );
}

const REDACTED_AUTHOR_FIELDS = {
  slug: '',
  city: null,
  state: null,
  bio: null,
  mission: null,
  email: null,
  website: null,
  avatarImage: null,
} as const;

export function encodeProposalAuthor<
  T extends {
    id: string;
    name: string | null;
    type?: string;
    profileUsers?: AuthorProfileUsers;
  },
>(row: T, pseudonyms: AuthorPseudonymIndex) {
  const { profileUsers, ...author } = row;
  // A pseudonym belongs to a person, so an organization author stays named
  // even when one of its members is anonymous in the process.
  const isPerson = author.type === undefined || author.type === 'individual';
  const participantNumber = isPerson
    ? getAuthorParticipantNumber(profileUsers, pseudonyms)
    : null;
  const isAnonymous =
    isPerson &&
    (participantNumber !== null ||
      Boolean(profileUsers?.some((member) => member.authUser?.isAnonymous)));
  if (!isAnonymous) {
    return { ...author, isAnonymous: false, participantNumber: null };
  }
  const isViewer = Boolean(
    pseudonyms.viewerAuthUserId &&
    profileUsers?.some(
      (member) => member.authUserId === pseudonyms.viewerAuthUserId,
    ),
  );
  if (participantNumber !== null && pseudonyms.instanceProfileId) {
    return {
      ...toPseudonymousProfile(author, {
        scopeProfileId: pseudonyms.instanceProfileId,
        participantNumber,
        keepId: isViewer,
      }),
      isAnonymous: true,
    };
  }
  return {
    ...author,
    ...REDACTED_AUTHOR_FIELDS,
    name: participantNumber === null ? author.name : '',
    isAnonymous: true,
    participantNumber,
  };
}
