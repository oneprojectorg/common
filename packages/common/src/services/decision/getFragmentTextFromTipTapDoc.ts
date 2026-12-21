import { isRecord } from '../../utils/isRecord';

/**
 * Extract a fragment's raw text from its TipTap JSON document, byte-for-byte
 * identical to the client-side `getFragmentPlainText` that reads the
 * Y.XmlFragment directly.
 *
 * The two MUST agree: client validation reads from Yjs and server validation
 * reads the stored fragment JSON. AJV's `oneOf` keyword is strict, so any
 * whitespace drift between the two paths surfaces as "X is invalid" for
 * dropdown values whose schema const has trailing whitespace (ONE-289).
 *
 * Distinct from `tiptapDocToPlainText`, which trims each block for
 * rendering/moderation; this preserves whitespace verbatim.
 */
export function getFragmentTextFromTipTapDoc(
  doc: { type?: string; content?: readonly unknown[] } | null | undefined,
): string {
  if (!doc?.content) {
    return '';
  }

  return doc.content.map(getBlockText).join('\n');
}

function getBlockText(node: unknown): string {
  if (!isRecord(node) || !Array.isArray(node.content)) {
    return '';
  }

  return node.content
    .map((child: unknown) =>
      isRecord(child) && typeof child.text === 'string'
        ? child.text
        : getBlockText(child),
    )
    .join('');
}
