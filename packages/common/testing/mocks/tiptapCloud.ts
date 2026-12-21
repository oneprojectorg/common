import type {
  TipTapDocument,
  TipTapFragmentResponse,
  TipTapVersion,
} from '@op/collab';
import { encodeFragmentsAsUpdate } from '@op/collab/fragments';
import { vi } from 'vitest';

/**
 * A fake TipTap Cloud REST API behind `globalThis.fetch`, for documents that
 * have no `collaboration_documents` row. It answers the requests of the real
 * `@op/collab` TipTap client (`https://<appId>.collab.tiptap.cloud/api/...`)
 * and passes every other request to the real `fetch`.
 *
 * - `GET documents/:name?format=json|text|yjs[&fragment=…][&version=n]`
 * - `GET documents/:name/versions`, `POST documents/:name/versions`
 *
 * An unknown document answers 404, as TipTap does.
 */
export type FakeTipTapCloud = {
  /** Sets the live fragments of a document. */
  setDocument: (name: string, fragments: TipTapFragmentResponse) => void;
  /** Sets the fragments of an existing version of a document. */
  setVersion: (
    name: string,
    version: number,
    fragments: TipTapFragmentResponse,
  ) => void;
  /** Every TipTap request, as `METHOD path?query`, in call order. */
  requests: string[];
  /** Puts the real `fetch` back. */
  restore: () => void;
};

const TIPTAP_HOST_SUFFIX = '.collab.tiptap.cloud';
const EMPTY_DOCUMENT: TipTapDocument = { type: 'doc', content: [] };

type FakeDocument = {
  live: TipTapFragmentResponse;
  versions: Map<
    number,
    { fragments: TipTapFragmentResponse; createdAt: string }
  >;
};

export function installFakeTipTapCloud(): FakeTipTapCloud {
  const documents = new Map<string, FakeDocument>();
  const requests: string[] = [];
  const realFetch = globalThis.fetch;

  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (!url.hostname.endsWith(TIPTAP_HOST_SUFFIX)) {
        return realFetch(input, init);
      }
      requests.push(`${request.method} ${url.pathname}${url.search}`);
      return answer({ request, url, documents });
    });

  return {
    setDocument: (name, fragments) => {
      const document = documents.get(name);
      if (document) {
        document.live = fragments;
      } else {
        documents.set(name, { live: fragments, versions: new Map() });
      }
    },
    setVersion: (name, version, fragments) => {
      const document = documents.get(name);
      if (!document) {
        throw new Error(`Set the live document ${name} first`);
      }
      document.versions.set(version, {
        fragments,
        createdAt: new Date().toISOString(),
      });
    },
    requests,
    restore: () => spy.mockRestore(),
  };
}

function answer({
  request,
  url,
  documents,
}: {
  request: Request;
  url: URL;
  documents: Map<string, FakeDocument>;
}): Response {
  const match = /^\/api\/documents\/([^/]+)(\/versions)?$/.exec(url.pathname);
  const document = match?.[1]
    ? documents.get(decodeURIComponent(match[1]))
    : undefined;
  if (!match || !document) {
    return new Response('Not Found', { status: 404 });
  }

  if (match[2]) {
    if (request.method === 'POST') {
      const next = Math.max(0, ...document.versions.keys()) + 1;
      document.versions.set(next, {
        fragments: document.live,
        createdAt: new Date().toISOString(),
      });
      return new Response(null, { status: 200 });
    }
    const versions: TipTapVersion[] = [...document.versions].map(
      ([version, { createdAt }]) => ({ version, createdAt }),
    );
    return Response.json(versions);
  }

  const versionParam = url.searchParams.get('version');
  const fragments =
    versionParam === null
      ? document.live
      : document.versions.get(Number(versionParam))?.fragments;
  if (!fragments) {
    return new Response('Not Found', { status: 404 });
  }

  const fragmentNames = url.searchParams.getAll('fragment');
  const format = url.searchParams.get('format');
  if (format === 'yjs') {
    return new Response(Buffer.from(encodeFragmentsAsUpdate(fragments)));
  }
  if (format === 'text') {
    return new Response(
      fragmentNames
        .map((name) => getText(fragments[name] ?? EMPTY_DOCUMENT))
        .join('\n'),
    );
  }
  return Response.json(
    Object.fromEntries(
      fragmentNames.map((name) => [name, fragments[name] ?? EMPTY_DOCUMENT]),
    ),
  );
}

function getText(node: unknown): string {
  if (typeof node !== 'object' || node === null) {
    return '';
  }
  const text = 'text' in node && typeof node.text === 'string' ? node.text : '';
  const content =
    'content' in node && Array.isArray(node.content) ? node.content : [];
  return text + content.map(getText).join('');
}
