export const COLLAB_TOKEN_ALGORITHM = 'HS256';
export const COLLAB_TOKEN_AUDIENCE = 'hocuspocus';
/** Claim that names the one document the token grants. */
export const COLLAB_TOKEN_DOCUMENT_CLAIM = 'doc';
export const COLLAB_TOKEN_LIFETIME_SECONDS = 30 * 60;

export const getCollabTokenSecret = (): string => {
  const secret = process.env.HOCUSPOCUS_JWT_SECRET;

  if (!secret) {
    throw new Error(
      'HOCUSPOCUS_JWT_SECRET must be set to sign or verify a collaboration token',
    );
  }

  return secret;
};

export const INTERNAL_TOKEN_AUDIENCE = 'hocuspocus-internal';
export const INTERNAL_TOKEN_LIFETIME_SECONDS = 60;
