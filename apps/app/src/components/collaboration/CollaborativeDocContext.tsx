'use client';

import {
  type CollabStatus,
  type CollabUser,
  useTiptapCollab,
} from '@/hooks/useTiptapCollab';
import type { TiptapCollabProvider } from '@tiptap-pro/provider';
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Doc } from 'yjs';

/**
 * Context value for collaborative document editing.
 * Provides access to the shared Yjs document and TipTap collaboration provider.
 */
interface CollaborativeDocContextValue {
  /** The shared Yjs document - all collaborative fields bind to this */
  ydoc: Doc;
  /** TipTap Cloud collaboration provider */
  provider: TiptapCollabProvider;
  /** Connection status */
  status: CollabStatus;
  /** Whether the document has synced with the server */
  isSynced: boolean;
  /** Current user info with assigned color */
  user: CollabUser;
}

/**
 * What the context holds: a connected document, or a local one with no
 * provider (see {@link LocalCollaborativeDocProvider}).
 */
type DocContextValue =
  | CollaborativeDocContextValue
  | (Omit<CollaborativeDocContextValue, 'provider'> & { provider: null });

const CollaborativeDocContext = createContext<DocContextValue | null>(null);

interface CollaborativeDocProviderProps {
  /** Unique document identifier for collaboration */
  docId: string;
  /** Fresh collaboration token per connect; must be referentially stable. */
  getToken: () => Promise<string>;
  /** User's display name for collaboration cursors */
  userName?: string;
  /** Loading state to show while the collaboration provider initializes */
  fallback?: ReactNode;
  children: ReactNode;
}

/**
 * Provider for collaborative document editing.
 * Creates a single Yjs document and TipTap provider shared by all child collaborative fields.
 * Renders the fallback until the provider is ready.
 *
 * @example
 * ```tsx
 * <CollaborativeDocProvider docId="proposal-123" getToken={getToken} userName="Alice" fallback={<Skeleton />}>
 *   <CollaborativeTitleField />
 *   <CollaborativeEditor />
 * </CollaborativeDocProvider>
 * ```
 */
export function CollaborativeDocProvider({
  docId,
  getToken,
  userName = 'Anonymous',
  fallback = null,
  children,
}: CollaborativeDocProviderProps) {
  const { ydoc, provider, status, isSynced, user } = useTiptapCollab({
    docId,
    getToken,
    userName,
  });

  if (!provider) {
    return <>{fallback}</>;
  }

  return (
    <CollaborativeDocContext.Provider
      value={{ ydoc, provider, status, isSynced, user }}
    >
      {children}
    </CollaborativeDocContext.Provider>
  );
}

/**
 * Renders collaborative fields against a Yjs document that lives only in this
 * browser tab: no provider, no server, nothing saved. For previews that need
 * the real fields to be usable, such as an admin trying out a proposal form.
 * The document is discarded on unmount.
 */
export function LocalCollaborativeDocProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [ydoc] = useState(() => new Doc());

  useEffect(() => () => ydoc.destroy(), [ydoc]);

  return (
    <CollaborativeDocContext.Provider
      value={{
        ydoc,
        provider: null,
        status: 'disconnected',
        isSynced: true,
        user: LOCAL_USER,
      }}
    >
      {children}
    </CollaborativeDocContext.Provider>
  );
}

const LOCAL_USER: CollabUser = { name: '', color: '' };

/** The connected document. Throws outside a `CollaborativeDocProvider`. */
export function useCollaborativeDoc(): CollaborativeDocContextValue {
  const ctx = useContext(CollaborativeDocContext);
  if (!ctx?.provider) {
    throw new Error(
      'useCollaborativeDoc must be used within a CollaborativeDocProvider',
    );
  }
  return ctx;
}

/** The connected document, or null outside a `CollaborativeDocProvider`. */
export function useOptionalCollaborativeDoc(): CollaborativeDocContextValue | null {
  const ctx = useContext(CollaborativeDocContext);
  return ctx?.provider ? ctx : null;
}

/**
 * The document a field binds to, connected or local. `provider` is null in a
 * local document, so a field adds cursors and snapshots only when it is set.
 */
export function useCollaborativeFieldDoc(): DocContextValue {
  const ctx = useContext(CollaborativeDocContext);
  if (!ctx) {
    throw new Error(
      'Collaborative fields must be used within a CollaborativeDocProvider or LocalCollaborativeDocProvider',
    );
  }
  return ctx;
}
