// Signs with the shared secret; must never reach a client bundle.
import 'server-only';
import jwt from 'jsonwebtoken';

import {
  COLLAB_TOKEN_ALGORITHM,
  COLLAB_TOKEN_AUDIENCE,
  COLLAB_TOKEN_DOCUMENT_CLAIM,
  COLLAB_TOKEN_LIFETIME_SECONDS,
  INTERNAL_TOKEN_AUDIENCE,
  INTERNAL_TOKEN_LIFETIME_SECONDS,
  getCollabTokenSecret,
} from './claims';

/** Mint a Hocuspocus JWT that may write one document. */
export function generateHocuspocusToken({
  userId,
  documentName,
}: {
  userId: string;
  documentName: string;
}): string {
  return jwt.sign(
    { [COLLAB_TOKEN_DOCUMENT_CLAIM]: documentName },
    getCollabTokenSecret(),
    {
      algorithm: COLLAB_TOKEN_ALGORITHM,
      audience: COLLAB_TOKEN_AUDIENCE,
      subject: userId,
      expiresIn: COLLAB_TOKEN_LIFETIME_SECONDS,
    },
  );
}

/** Mint a short-lived JWT for the Hocuspocus internal endpoints. */
export function generateInternalToken(): string {
  return jwt.sign({}, getCollabTokenSecret(), {
    algorithm: COLLAB_TOKEN_ALGORITHM,
    audience: INTERNAL_TOKEN_AUDIENCE,
    expiresIn: INTERNAL_TOKEN_LIFETIME_SECONDS,
  });
}
