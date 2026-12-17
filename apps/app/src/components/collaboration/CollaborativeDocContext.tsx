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

const CollaborativeDocContext =
  createContext<CollaborativeDocContextValue | null>(null);

/**
 * What a field binds to. `provider` is null in a local document (see
 * {@link LocalCollaborativeDocProvider}), so a field adds cursors and
 * snapshots only when it is set.
 */
type CollaborativeFieldDoc = Pick<
  CollaborativeDocContextValue,
  'ydoc' | 'user'
> & { provider: TiptapCollabProvider | null };

const LocalCollaborativeDocContext =
  createContext<CollaborativeFieldDoc | null>(null);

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
  const [value] = useState<CollaborativeFieldDoc>(() => ({
    ydoc: new Doc(),
    provider: null,
    user: LOCAL_USER,
  }));

  useEffect(() => () => value.ydoc.destroy(), [value]);

  return (
    <LocalCollaborativeDocContext.Provider value={value}>
      {children}
    </LocalCollaborativeDocContext.Provider>
  );
}

const LOCAL_USER: CollabUser = { name: '', color: '' };

export function useCollaborativeDoc(): CollaborativeDocContextValue {
  const ctx = useContext(CollaborativeDocContext);
  if (!ctx) {
    throw new Error(
      'useCollaborativeDoc must be used within a CollaborativeDocProvider',
    );
  }
  return ctx;
}

export function useOptionalCollaborativeDoc(): CollaborativeDocContextValue | null {
  return useContext(CollaborativeDocContext);
}

/** The document a field binds to: the connected one, else a local one. */
export function useCollaborativeFieldDoc(): CollaborativeFieldDoc {
  const connected = useContext(CollaborativeDocContext);
  const local = useContext(LocalCollaborativeDocContext);
  const ctx = connected ?? local;
  if (!ctx) {
    throw new Error(
      'Collaborative fields must be used within a CollaborativeDocProvider or LocalCollaborativeDocProvider',
    );
  }
  return ctx;
}
