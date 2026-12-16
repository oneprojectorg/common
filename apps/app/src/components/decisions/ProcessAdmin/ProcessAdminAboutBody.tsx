'use client';

import { sanitizeTiptapDoc } from '@op/common/client';
import { RichTextViewer } from '@op/sense/RichTextEditor';
import { useMemo } from 'react';

import { getViewerExtensions } from '@/components/RichTextEditor/editorConfig';

import type { AboutBody } from './ProcessAdminAboutView';

/** A stored About body drawn in the browser, for when the server-rendered one is stale. */
export function AboutBodyViewer({ body }: { body: AboutBody }) {
  const viewerExtensions = useMemo(() => getViewerExtensions(), []);

  return (
    <RichTextViewer
      extensions={viewerExtensions}
      content={typeof body === 'string' ? body : sanitizeTiptapDoc(body)}
    />
  );
}
