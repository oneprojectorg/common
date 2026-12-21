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

/** One fragment of a collaborative document as ProseMirror JSON. */
export type CollabDocument = {
  type: string;
  content?: unknown[];
};

/** Fragments of one document as ProseMirror JSON, keyed by fragment name. */
export type CollabFragments = Record<string, CollabDocument>;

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

/**
 * The fragments as one Yjs update, mapped as y-prosemirror maps ProseMirror
 * JSON: a node is an `XmlElement` with its attrs as attributes, text is an
 * `XmlText` with its marks as formats. The inverse of `getFragmentsJson`.
 */
export function encodeFragmentsAsUpdate(
  fragments: CollabFragments,
): Uint8Array {
  const ydoc = new Y.Doc();
  try {
    for (const [name, document] of Object.entries(fragments)) {
      const nodes = toYNodes(document.content ?? []);
      if (nodes.length > 0) {
        ydoc.getXmlFragment(name).insert(0, nodes);
      }
    }
    return Y.encodeStateAsUpdate(ydoc);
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

// y-prosemirror stores each non-null attr value as it is; Yjs's default
// element type would only take strings.
type NodeAttributes = Record<string, NonNullable<unknown>>;

type JsonNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: unknown[];
  text?: string;
  marks?: unknown[];
};

function toYNodes(content: unknown[]): Array<Y.XmlElement | Y.XmlText> {
  // `unknown[]`: an element typed with `NodeAttributes` is not a default
  // `XmlElement`; `isXmlNode` narrows the list back.
  const nodes: unknown[] = [];
  let text: Y.XmlText | null = null;
  // An unattached `XmlText` reports length 0 until it joins a document.
  let textLength = 0;

  for (const node of content.filter(isJsonNode)) {
    if (node.type === 'text') {
      text ??= new Y.XmlText();
      const value = node.text ?? '';
      text.insert(textLength, value, toFormat(node.marks ?? []));
      textLength += value.length;
      continue;
    }
    if (text) {
      nodes.push(text);
      text = null;
      textLength = 0;
    }
    const element = new Y.XmlElement<NodeAttributes>(node.type);
    for (const [key, value] of Object.entries(node.attrs ?? {})) {
      if (value != null) {
        element.setAttribute(key, value);
      }
    }
    element.insert(0, toYNodes(node.content ?? []));
    nodes.push(element);
  }

  if (text) {
    nodes.push(text);
  }
  return nodes.filter(isXmlNode);
}

function isXmlNode(node: unknown): node is Y.XmlElement | Y.XmlText {
  return node instanceof Y.XmlElement || node instanceof Y.XmlText;
}

function toFormat(marks: unknown[]): Record<string, unknown> {
  return Object.fromEntries(
    marks.filter(isJsonNode).map((mark) => [mark.type, mark.attrs ?? {}]),
  );
}

function isJsonNode(value: unknown): value is JsonNode {
  return isRecord(value) && typeof value.type === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
