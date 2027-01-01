import { describe, expect, it } from 'vitest';

import { encodeProposalAuthor } from './proposalAuthor';

const claimed = (authUserId: string) => ({
  authUserId,
  authUser: { isAnonymous: false },
});
const unclaimed = (authUserId: string) => ({
  authUserId,
  authUser: { isAnonymous: true },
});

describe('encodeProposalAuthor anonymity', () => {
  const isAnonymous = (
    profileUsers: Parameters<typeof encodeProposalAuthor>[0]['profileUsers'],
    pseudonyms: Map<string, number>,
  ) =>
    encodeProposalAuthor(
      { id: 'profile-1', name: 'Ada', type: 'individual', profileUsers },
      pseudonyms,
    ).isAnonymous;

  it('is false for a claimed account with no pseudonym in this process', () => {
    expect(isAnonymous([claimed('u1')], new Map())).toBe(false);
  });

  it('is true while the account is unclaimed, even with no pseudonym', () => {
    expect(isAnonymous([unclaimed('u1')], new Map())).toBe(true);
  });

  it('is true when the author has a pseudonym in this process', () => {
    expect(isAnonymous([claimed('u1')], new Map([['u1', 483]]))).toBe(true);
  });

  it("is false when only another account's pseudonym is in the index", () => {
    expect(isAnonymous([claimed('u1')], new Map([['u2', 483]]))).toBe(false);
  });

  it('treats a legacy user profile as a person', () => {
    expect(
      encodeProposalAuthor(
        {
          id: 'profile-1',
          name: 'Ada',
          type: 'user',
          profileUsers: [claimed('u1')],
        },
        new Map([['u1', 483]]),
      ).isAnonymous,
    ).toBe(true);
  });

  it('is false when the join returned no rows or data is missing', () => {
    expect(isAnonymous([], new Map())).toBe(false);
    expect(isAnonymous(null, new Map())).toBe(false);
    expect(isAnonymous(undefined, new Map())).toBe(false);
    expect(isAnonymous([{ authUserId: 'u1', authUser: null }], new Map())).toBe(
      false,
    );
  });
});

describe('encodeProposalAuthor', () => {
  const author = {
    id: 'profile-1',
    name: 'Ada Lovelace',
    slug: 'ada-lovelace',
    type: 'individual',
    bio: 'Lives at 12 Main St',
    mission: 'Local housing',
    email: 'real.person@example.org',
    website: 'https://realperson.example.org',
    city: 'Springfield',
    state: 'IL',
    avatarImage: { id: 'img-1', name: 'avatars/real-face.jpg' },
  };

  it('keeps a named author intact', () => {
    const encoded = encodeProposalAuthor(
      { ...author, profileUsers: [claimed('u1')] },
      new Map(),
    );

    expect(encoded).toEqual({
      ...author,
      isAnonymous: false,
      participantNumber: null,
    });
    expect(encoded).not.toHaveProperty('profileUsers');
  });

  it('replaces every identifying field with the participant number', () => {
    const encoded = encodeProposalAuthor(
      { ...author, profileUsers: [claimed('u1')] },
      new Map([['u1', 483]]),
    );

    expect(encoded).toEqual({
      id: 'profile-1',
      name: '',
      slug: '',
      type: 'individual',
      bio: null,
      mission: null,
      email: null,
      website: null,
      city: null,
      state: null,
      avatarImage: null,
      avatarImageId: null,
      headerImage: null,
      individual: null,
      isAnonymous: true,
      participantNumber: 483,
    });
  });

  it('redacts an unclaimed account and keeps its signup name', () => {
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
    expect(encoded.participantNumber).toBeNull();
    expect(encoded.email).toBeNull();
    expect(encoded.avatarImage).toBeNull();
  });

  it('redacts the avatar image id of an author with no process scope', () => {
    const encoded = encodeProposalAuthor(
      {
        ...author,
        avatarImageId: 'img-1',
        profileUsers: [claimed('u1')],
      },
      new Map([['u1', 483]]),
    );

    expect(encoded.avatarImageId).toBeNull();
  });
});
