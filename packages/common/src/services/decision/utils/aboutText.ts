import { getTextPreview } from '@op/core';
import type { JSONContent } from '@tiptap/core';

import { isRecord } from '../../../utils/isRecord';

/**
 * Whether the stored overview body holds anything to show. A body the admin
 * typed and then cleared is saved as a doc of empty blocks, so it counts as
 * empty. `RichTextRenderer` sanitizes the doc itself.
 */
export function hasViewableOverviewBody(
  body: string | JSONContent | undefined,
): body is string | JSONContent {
  if (!body) {
    return false;
  }

  if (typeof body === 'string') {
    return body.replace(EMPTY_HTML_PARAGRAPH, '').trim() !== '';
  }

  return getChildren(body).some(hasVisibleContent);
}

/** Launch needs words, so an image or a rule alone does not count. */
export function hasAboutText({
  body,
  description,
}: {
  body: string | JSONContent | undefined;
  description: string | null | undefined;
}): boolean {
  return hasBodyText(body) || hasHtmlText(description);
}

const EMPTY_HTML_PARAGRAPH = /<p>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/g;

const BLOCKS_THAT_SHOW_ONLY_THEIR_CHILDREN = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'bulletList',
  'orderedList',
  'listItem',
  'hardBreak',
]);

function hasVisibleContent(node: JSONContent): boolean {
  if (node.type === 'text') {
    return hasText(node);
  }

  const children = getChildren(node);
  if (children.length) {
    return children.some(hasVisibleContent);
  }

  return !BLOCKS_THAT_SHOW_ONLY_THEIR_CHILDREN.has(node.type ?? '');
}

function hasBodyText(body: string | JSONContent | undefined): boolean {
  if (typeof body === 'string') {
    return hasHtmlText(body);
  }
  return body !== undefined && hasTextNode(body);
}

function hasTextNode(node: JSONContent): boolean {
  if (node.type === 'text') {
    return hasText(node);
  }
  return getChildren(node).some(hasTextNode);
}

function hasText(node: JSONContent): boolean {
  return typeof node.text === 'string' && node.text.trim() !== '';
}

function hasHtmlText(html: string | null | undefined): boolean {
  return Boolean(html && getTextPreview({ content: html }));
}

// Stored docs are untyped JSON, so content may not be an array of nodes.
function getChildren(node: JSONContent): JSONContent[] {
  return Array.isArray(node.content) ? node.content.filter(isRecord) : [];
}
