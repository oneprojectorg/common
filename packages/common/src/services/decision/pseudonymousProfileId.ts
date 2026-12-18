import { type SQL, type SQLWrapper, sql } from '@op/db/client';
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

export const pseudonymousProfileIdSql = (
  scopeProfileId: string,
  participantNumber: SQLWrapper,
): SQL<string> => {
  const hex = sql`encode(sha256(convert_to('pseudonym:' || ${scopeProfileId}::text || ':' || (${participantNumber})::text, 'UTF8')), 'hex')`;
  return sql<string>`(substr(${hex}, 1, 8) || '-' || substr(${hex}, 9, 4) || '-8' || substr(${hex}, 14, 3) || '-' || to_hex(((position(substr(${hex}, 17, 1) in '0123456789abcdef') - 1) & 3) | 8) || substr(${hex}, 18, 3) || '-' || substr(${hex}, 21, 12))::uuid`;
};

const REDACTED_PROFILE_FIELDS = {
  slug: '',
  city: null,
  state: null,
  bio: null,
  mission: null,
  email: null,
  website: null,
  avatarImage: null,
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
