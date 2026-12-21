import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';

import {
  generateHocuspocusToken,
  generateInternalToken,
} from './hocuspocusToken';
import { verifyCollabToken, verifyInternalToken } from './verify';

vi.mock('server-only', () => ({}));

const SECRET = 'test-hocuspocus-secret';

vi.stubEnv('HOCUSPOCUS_JWT_SECRET', SECRET);

describe('verifyCollabToken', () => {
  it('returns the user of a token minted for the same document', () => {
    const token = generateHocuspocusToken({
      userId: 'user-1',
      documentName: 'doc-a',
    });

    expect(verifyCollabToken(token, 'doc-a')).toEqual({ userId: 'user-1' });
  });

  it('signs HS256 for the hocuspocus audience with a 30-minute expiry', () => {
    const token = generateHocuspocusToken({
      userId: 'user-1',
      documentName: 'doc-a',
    });
    const decoded = jwt.decode(token, { complete: true });

    expect(decoded?.header.alg).toBe('HS256');
    expect(decoded?.payload).toMatchObject({
      sub: 'user-1',
      doc: 'doc-a',
      aud: 'hocuspocus',
    });
    if (
      typeof decoded?.payload === 'string' ||
      !decoded?.payload.exp ||
      !decoded.payload.iat
    ) {
      throw new Error('Expected exp and iat claims');
    }
    expect(decoded.payload.exp - decoded.payload.iat).toBe(30 * 60);
  });

  it('rejects a token minted for another document', () => {
    const token = generateHocuspocusToken({
      userId: 'user-1',
      documentName: 'doc-a',
    });

    expect(() => verifyCollabToken(token, 'doc-b')).toThrow(
      'does not grant this document',
    );
  });

  it('rejects a token signed with another secret', () => {
    const token = jwt.sign({ doc: 'doc-a' }, 'other-secret', {
      algorithm: 'HS256',
      audience: 'hocuspocus',
      subject: 'user-1',
      expiresIn: 60,
    });

    expect(() => verifyCollabToken(token, 'doc-a')).toThrow(
      jwt.JsonWebTokenError,
    );
  });

  it('rejects a token for another audience', () => {
    const token = jwt.sign({ doc: 'doc-a' }, SECRET, {
      algorithm: 'HS256',
      audience: 'Documents',
      subject: 'user-1',
      expiresIn: 60,
    });

    expect(() => verifyCollabToken(token, 'doc-a')).toThrow(
      jwt.JsonWebTokenError,
    );
  });

  it('rejects an expired token', () => {
    const token = jwt.sign(
      { doc: 'doc-a', exp: Math.floor(Date.now() / 1000) - 60 },
      SECRET,
      { algorithm: 'HS256', audience: 'hocuspocus', subject: 'user-1' },
    );

    expect(() => verifyCollabToken(token, 'doc-a')).toThrow(
      jwt.TokenExpiredError,
    );
  });

  it('rejects a token with no expiry', () => {
    const token = jwt.sign({ doc: 'doc-a' }, SECRET, {
      algorithm: 'HS256',
      audience: 'hocuspocus',
      subject: 'user-1',
    });

    expect(() => verifyCollabToken(token, 'doc-a')).toThrow('no expiry');
  });

  it('rejects a token with no subject', () => {
    const token = jwt.sign({ doc: 'doc-a' }, SECRET, {
      algorithm: 'HS256',
      audience: 'hocuspocus',
      expiresIn: 60,
    });

    expect(() => verifyCollabToken(token, 'doc-a')).toThrow('no subject');
  });

  it('fails hard when the secret is missing', () => {
    vi.stubEnv('HOCUSPOCUS_JWT_SECRET', '');

    try {
      expect(() =>
        generateHocuspocusToken({ userId: 'user-1', documentName: 'doc-a' }),
      ).toThrow('HOCUSPOCUS_JWT_SECRET');
    } finally {
      vi.stubEnv('HOCUSPOCUS_JWT_SECRET', SECRET);
    }
  });
});

describe('verifyInternalToken', () => {
  it('accepts a token from generateInternalToken, signed HS256 with a 60-second expiry', () => {
    const token = generateInternalToken();
    const decoded = jwt.decode(token, { complete: true });

    expect(() => verifyInternalToken(token)).not.toThrow();
    expect(decoded?.header.alg).toBe('HS256');
    if (
      typeof decoded?.payload === 'string' ||
      !decoded?.payload.exp ||
      !decoded.payload.iat
    ) {
      throw new Error('Expected exp and iat claims');
    }
    expect(decoded.payload.aud).toBe('hocuspocus-internal');
    expect(decoded.payload.exp - decoded.payload.iat).toBe(60);
  });

  it('rejects a collaboration token', () => {
    const token = generateHocuspocusToken({
      userId: 'user-1',
      documentName: 'doc-a',
    });

    expect(() => verifyInternalToken(token)).toThrow(jwt.JsonWebTokenError);
  });

  it('rejects a token signed with another secret', () => {
    const token = jwt.sign({}, 'other-secret', {
      algorithm: 'HS256',
      audience: 'hocuspocus-internal',
      expiresIn: 60,
    });

    expect(() => verifyInternalToken(token)).toThrow(jwt.JsonWebTokenError);
  });

  it('rejects a token with no expiry', () => {
    const token = jwt.sign({}, SECRET, {
      algorithm: 'HS256',
      audience: 'hocuspocus-internal',
    });

    expect(() => verifyInternalToken(token)).toThrow('no expiry');
  });
});
