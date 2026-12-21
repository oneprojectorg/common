import jwt from 'jsonwebtoken';

import {
  COLLAB_TOKEN_ALGORITHM,
  COLLAB_TOKEN_AUDIENCE,
  COLLAB_TOKEN_DOCUMENT_CLAIM,
  getCollabTokenSecret,
} from './claims';

/** Verify a token from `generateCollabToken` and check it grants `documentName`. */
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
