import { createHash } from 'node:crypto';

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

export const REDACTED_PROFILE_FIELDS = {
  slug: '',
  city: null,
  state: null,
  bio: null,
  mission: null,
  email: null,
  website: null,
  avatarImage: null,
  avatarImageId: null,
  headerImage: null,
  individual: null,
} as const;

export const toPseudonymousProfile = <P extends { id: string }>(
  profile: P,
  {
    scopeProfileId,
    participantNumber,
    keepId,
  }: { scopeProfileId: string; participantNumber: number; keepId: boolean },
) => ({
  ...profile,
  ...REDACTED_PROFILE_FIELDS,
  name: '',
  id: keepId
    ? profile.id
    : pseudonymousProfileId(scopeProfileId, participantNumber),
  participantNumber,
});
