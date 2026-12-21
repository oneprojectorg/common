import jwt from 'jsonwebtoken';

import {
  COLLAB_TOKEN_ALGORITHM,
  COLLAB_TOKEN_AUDIENCE,
  COLLAB_TOKEN_DOCUMENT_CLAIM,
  INTERNAL_TOKEN_AUDIENCE,
  getCollabTokenSecret,
} from './claims';

/** Verify a token from `generateHocuspocusToken` and check it grants `documentName`. */
export function verifyCollabToken(
  token: string,
  documentName: string,
): { userId: string } {
  const payload = jwt.verify(token, getCollabTokenSecret(), {
    algorithms: [COLLAB_TOKEN_ALGORITHM],
    audience: COLLAB_TOKEN_AUDIENCE,
  });

  if (typeof payload === 'string') {
    throw new Error('Collaboration token payload is not a JSON object');
  }

  if (typeof payload.exp !== 'number') {
    throw new Error('Collaboration token has no expiry');
  }

  if (payload[COLLAB_TOKEN_DOCUMENT_CLAIM] !== documentName) {
    throw new Error('Collaboration token does not grant this document');
  }

  if (typeof payload.sub !== 'string' || payload.sub === '') {
    throw new Error('Collaboration token has no subject');
  }

  return { userId: payload.sub };
}

/** Verify a token from `generateInternalToken`; throws when it is invalid. */
export function verifyInternalToken(token: string): void {
  const payload = jwt.verify(token, getCollabTokenSecret(), {
    algorithms: [COLLAB_TOKEN_ALGORITHM],
    audience: INTERNAL_TOKEN_AUDIENCE,
  });

  if (typeof payload === 'string' || typeof payload.exp !== 'number') {
    throw new Error('Internal token has no expiry');
  }
}
