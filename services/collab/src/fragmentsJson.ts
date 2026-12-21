import * as Y from 'yjs';

type ProsemirrorMark = {
  type: string;
  attrs?: Record<string, unknown>;
};

type ProsemirrorNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Array<ProsemirrorNode | ProsemirrorNode[]>;
  text?: string;
  marks?: ProsemirrorMark[];
};

type FragmentsJson = Record<string, ProsemirrorNode>;

// Overlapping marks of one type are stored as `<type>--<8-char hash>`.
const HASHED_MARK_NAME = /^(.*)--[a-zA-Z0-9+/=]{8}$/;

/** The Yjs update of a new document with nothing in it. */
export function createEmptyDocumentUpdate(): Uint8Array {
  return Y.encodeStateAsUpdate(new Y.Doc());
}

/**
 * Every top-level fragment of a Yjs update as ProseMirror JSON, keyed by name.
 * Mirrors y-prosemirror's `yXmlFragmentToProsemirrorJSON`, which TipTap Cloud's
 * `format=json` returned, so readers see the same shape.
 */
export function getFragmentsJson(update: Uint8Array): FragmentsJson {
  const ydoc = new Y.Doc();
  try {
    Y.applyUpdate(ydoc, update);
    // After `applyUpdate` each top-level type is a bare `AbstractType` until it is read as a fragment.
    return Object.fromEntries(
      [...ydoc.share.keys()].map((name) => [
        name,
        {
          type: 'doc',
          content: ydoc.getXmlFragment(name).toArray().map(toProsemirrorJson),
        },
      ]),
    );
  } finally {
    ydoc.destroy();
  }
}

function toProsemirrorJson(
  node: Y.XmlElement | Y.XmlText | Y.XmlHook,
): ProsemirrorNode | ProsemirrorNode[] {
  if (node instanceof Y.XmlText) {
    const delta: unknown[] = node.toDelta();
    return delta.map(toTextNode);
  }
  if (node instanceof Y.XmlElement) {
    const json: ProsemirrorNode = { type: node.nodeName };
    const attrs: Record<string, unknown> = node.getAttributes();
    if (Object.keys(attrs).length > 0) {
      json.attrs = attrs;
    }
    const children = node.toArray();
    if (children.length > 0) {
      json.content = children.map(toProsemirrorJson).flat();
    }
    return json;
  }
  throw new Error('Unexpected Yjs node in an XML fragment');
}

function toTextNode(operation: unknown): ProsemirrorNode {
  if (!isRecord(operation) || typeof operation.insert !== 'string') {
    throw new Error('Unexpected embed in a Yjs text node');
  }
  const text: ProsemirrorNode = { type: 'text', text: operation.insert };
  const { attributes } = operation;
  if (isRecord(attributes)) {
    text.marks = Object.entries(attributes).map(([name, attrs]) => ({
      type: HASHED_MARK_NAME.exec(name)?.[1] ?? name,
      ...(isRecord(attrs) && Object.keys(attrs).length > 0 && { attrs }),
    }));
  }
  return text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
