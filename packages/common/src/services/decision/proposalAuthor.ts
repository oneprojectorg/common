// Wide because baseProfileEncoder needs the whole profile; the explicit list keeps the search tsvector out of the lateral joins.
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

// Shared so a read can't omit the profileUsers join — without it every author folds to "not anonymous" and gets a profile link.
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

export type ProcessMembership = {
  authUserId: string;
  isAnonymous: boolean;
  name: string | null;
};

/** The author's membership rows on one process instance's profile, by authUserId. */
export type ProcessMembershipIndex = ReadonlyMap<string, ProcessMembership>;

export const EMPTY_MEMBERSHIPS: ProcessMembershipIndex = new Map();

// OR both gates: an unclaimed account (auth flag) is anonymous everywhere; a
// claimed one is anonymous exactly where its membership row says so.
export function isAnonymousAuthor(
  profileUsers: AuthorProfileUsers,
  memberships: ProcessMembershipIndex,
): boolean {
  return Boolean(
    profileUsers?.some(
      (member) =>
        member.authUser?.isAnonymous ||
        memberships.get(member.authUserId)?.isAnonymous,
    ),
  );
}

/** The per-process "Participant N" pseudonym, when this process minted one. */
export function getAuthorPseudonym(
  profileUsers: AuthorProfileUsers,
  memberships: ProcessMembershipIndex,
): string | null {
  return (
    profileUsers
      ?.map((member) => memberships.get(member.authUserId))
      .find((membership) => membership?.isAnonymous && membership.name)?.name ??
    null
  );
}

// Everything on the wide author row that could tie the pseudonym back to a
// person. The display name is replaced, not redacted: the membership row's
// per-process pseudonym, or the profile name for an unclaimed visitor, whose
// signup already named it "Participant N".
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

/**
 * Folds the auth flag and the author's membership row on this proposal's
 * process into the single `isAnonymous` flag every proposal read ships, and
 * redacts an anonymous author's identifying fields server-side so no rendering
 * surface can leak what the flag hides. `memberships` comes from
 * `getProcessMembershipIndex` for the proposal's own instance — passing
 * another instance's index breaks the per-process promise.
 */
export function encodeProposalAuthor<
  T extends {
    name: string | null;
    profileUsers?: AuthorProfileUsers;
  },
>(row: T, memberships: ProcessMembershipIndex) {
  const { profileUsers, ...author } = row;
  if (!isAnonymousAuthor(profileUsers, memberships)) {
    return { ...author, isAnonymous: false };
  }
  return {
    ...author,
    ...REDACTED_AUTHOR_FIELDS,
    name: getAuthorPseudonym(profileUsers, memberships) ?? author.name,
    isAnonymous: true,
  };
}
