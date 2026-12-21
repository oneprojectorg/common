'use client';

import type { JSONContent } from '@tiptap/react';
import { type ReactNode, createContext, useContext } from 'react';

/** Version history went with TipTap Cloud and is not rebuilt on Hocuspocus yet. */
export const IS_VERSION_HISTORY_AVAILABLE = false;

/** A saved document version: its number and its creation time in epoch ms. */
export interface ProposalVersion {
  version: number;
  date: number;
}

interface VersionPreviewState {
  tiptapVersion: ProposalVersion | null;
  fragmentContents: Record<string, JSONContent | null>;
}

const VersionPreviewContext = createContext<VersionPreviewState | null>(null);

/**
 * Provides the document version selected for preview. While version history
 * is unavailable none is ever selected, so the editor shows the live document.
 */
export function VersionPreviewProvider({ children }: { children: ReactNode }) {
  return (
    <VersionPreviewContext.Provider value={null}>
      {children}
    </VersionPreviewContext.Provider>
  );
}

export function useOptionalVersionPreview(): VersionPreviewState | null {
  return useContext(VersionPreviewContext);
}
