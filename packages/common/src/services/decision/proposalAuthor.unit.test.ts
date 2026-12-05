import { describe, expect, it } from 'vitest';

import {
  type ProcessMembership,
  encodeProposalAuthor,
  isAnonymousAuthor,
} from './proposalAuthor';

const claimed = (authUserId: string) => ({
  authUserId,
  authUser: { isAnonymous: false },
});
const unclaimed = (authUserId: string) => ({
  authUserId,
  authUser: { isAnonymous: true },
});

const memberships = (rows: ProcessMembership[]) =>
  new Map(rows.map((row) => [row.authUserId, row]));

describe('isAnonymousAuthor', () => {
  it('is false for a claimed account with no anonymous membership', () => {
    expect(isAnonymousAuthor([claimed('u1')], new Map())).toBe(false);
  });

  it('is true while the account is unclaimed, even with no membership row', () => {
    expect(isAnonymousAuthor([unclaimed('u1')], new Map())).toBe(true);
  });

  it('is true when the membership row in this process is anonymous', () => {
    expect(
      isAnonymousAuthor(
        [claimed('u1')],
        memberships([
          { authUserId: 'u1', isAnonymous: true, name: 'Participant 46' },
        ]),
      ),
    ).toBe(true);
  });

  it('is false in another process: the same author with an empty index', () => {
    // The per-process promise: an anonymous membership in process B never
    // bleeds into process A's reads.
    expect(isAnonymousAuthor([claimed('u1')], new Map())).toBe(false);
  });

  it('is false for a named membership row', () => {
    expect(
      isAnonymousAuthor(
        [claimed('u1')],
        memberships([
          { authUserId: 'u1', isAnonymous: false, name: 'Ada Lovelace' },
        ]),
      ),
    ).toBe(false);
  });

  it('is false when the join returned no rows or data is missing', () => {
    expect(isAnonymousAuthor([], new Map())).toBe(false);
    expect(isAnonymousAuthor(null, new Map())).toBe(false);
    expect(isAnonymousAuthor(undefined, new Map())).toBe(false);
    expect(
      isAnonymousAuthor([{ authUserId: 'u1', authUser: null }], new Map()),
    ).toBe(false);
  });
});

describe('encodeProposalAuthor', () => {
  const author = {
    id: 'profile-1',
    name: 'Ada Lovelace',
    slug: 'ada-lovelace',
    bio: 'Lives at 12 Main St',
    mission: 'Local housing',
    email: 'real.person@example.org',
    website: 'https://realperson.example.org',
    city: 'Springfield',
    state: 'IL',
    avatarImage: { id: 'img-1', name: 'avatars/real-face.jpg' },
  };

  it('keeps a named author intact and folds the flag to false', () => {
    const encoded = encodeProposalAuthor(
      { ...author, profileUsers: [claimed('u1')] },
      new Map(),
    );

    expect(encoded).toEqual({ ...author, isAnonymous: false });
    expect(encoded).not.toHaveProperty('profileUsers');
  });

  it('redacts to the membership pseudonym when this process is anonymous', () => {
    const encoded = encodeProposalAuthor(
      { ...author, profileUsers: [claimed('u1')] },
      memberships([
        { authUserId: 'u1', isAnonymous: true, name: 'Participant 46' },
      ]),
    );

    expect(encoded).toEqual({
      id: 'profile-1',
      name: 'Participant 46',
      slug: '',
      bio: null,
      mission: null,
      email: null,
      website: null,
      city: null,
      state: null,
      avatarImage: null,
      isAnonymous: true,
    });
  });

  it('redacts an unclaimed account and keeps its signup pseudonym as the name', () => {
    const encoded = encodeProposalAuthor(
      {
        ...author,
        name: 'Participant 7',
        profileUsers: [unclaimed('u1')],
      },
      new Map(),
    );

    expect(encoded.isAnonymous).toBe(true);
    expect(encoded.name).toBe('Participant 7');
    expect(encoded.email).toBeNull();
    expect(encoded.avatarImage).toBeNull();
  });

  it('shows the real identity in a process whose membership row is named', () => {
    const encoded = encodeProposalAuthor(
      { ...author, profileUsers: [claimed('u1')] },
      memberships([
        { authUserId: 'u1', isAnonymous: false, name: 'Ada Lovelace' },
      ]),
    );

    expect(encoded).toEqual({ ...author, isAnonymous: false });
  });
});
