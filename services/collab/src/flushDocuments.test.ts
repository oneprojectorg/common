import { afterEach, describe, expect, it, vi } from 'vitest';

import { flushDocuments } from './flushDocuments';
import { verifyInternalToken } from './server/verify';

vi.mock('server-only', () => ({}));

vi.stubEnv('HOCUSPOCUS_JWT_SECRET', 'test-hocuspocus-secret');

describe('flushDocuments', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubEnv('HOCUSPOCUS_INTERNAL_URL', '');
  });

  function stubFetch(response: () => Response) {
    const requests: Request[] = [];
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      requests.push(new Request(input, init));
      return response();
    });
    return requests;
  }

  it('posts the names to the Hocuspocus flush endpoint with an internal token', async () => {
    vi.stubEnv('HOCUSPOCUS_INTERNAL_URL', 'http://collab.internal:9000/');
    const requests = stubFetch(
      () => new Response('{"flushed":[]}', { status: 200 }),
    );

    await flushDocuments(['proposal-1', 'proposal-2']);

    const [request] = requests;
    if (!request) {
      throw new Error('fetch was not called');
    }
    expect(request.method).toBe('POST');
    expect(request.url).toBe('http://collab.internal:9000/internal/flush');
    await expect(request.json()).resolves.toEqual({
      names: ['proposal-1', 'proposal-2'],
    });
    const authorization = request.headers.get('Authorization') ?? '';
    expect(authorization).toMatch(/^Bearer /);
    expect(() =>
      verifyInternalToken(authorization.slice('Bearer '.length)),
    ).not.toThrow();
  });

  it('uses the local Hocuspocus port when no URL is configured', async () => {
    const requests = stubFetch(() => new Response(null, { status: 200 }));

    await flushDocuments(['proposal-1']);

    expect(requests[0]?.url).toBe('http://127.0.0.1:4400/internal/flush');
  });

  it('sends nothing for an empty list', async () => {
    const requests = stubFetch(() => new Response(null, { status: 200 }));

    await flushDocuments([]);

    expect(requests).toHaveLength(0);
  });

  it('throws when Hocuspocus does not answer 2xx', async () => {
    stubFetch(() => new Response(null, { status: 500 }));

    await expect(flushDocuments(['proposal-1'])).rejects.toThrow('status 500');
  });
});
