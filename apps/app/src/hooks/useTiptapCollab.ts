'use client';

import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { getAvatarColorForString } from '@op/styles/constants';
import { TiptapCollabProvider } from '@tiptap-pro/provider';
import { HocuspocusProvider } from 'hocuspocus-provider-v4';
import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';

import { useTranslations } from '@/lib/i18n';

export type CollabStatus = 'connecting' | 'connected' | 'disconnected';

/** Where a document lives: TipTap Cloud, or our own collaboration server. */
export type CollabBackend = 'tiptap' | 'hocuspocus';

export type CollabProvider = TiptapCollabProvider | HocuspocusProvider;

export interface CollabToken {
  token: string;
  backend: CollabBackend;
}

/** The first rejection is a normal token expiry. */
const MAX_TOKEN_REJECTIONS = 3;

export interface CollabUser {
  name: string;
  color: string;
}

export interface UseTiptapCollabOptions {
  docId: string;
  /**
   * Called on every connect; must be referentially stable. The backend of the
   * first answer selects the provider.
   */
  getToken: () => Promise<CollabToken>;
  /** User's display name for the collaboration cursor */
  userName?: string;
}

export interface UseTiptapCollabReturn {
  ydoc: Y.Doc;
  provider: CollabProvider | null;
  status: CollabStatus;
  isSynced: boolean;
  isConnected: boolean;
  /** User object with assigned color for this session */
  user: CollabUser;
}

/**
 * Initialize the collaboration provider for the document's backend: TipTap
 * Cloud, or our Hocuspocus server.
 */
export function useTiptapCollab({
  docId,
  getToken,
  userName = 'Anonymous',
}: UseTiptapCollabOptions): UseTiptapCollabReturn {
  const t = useTranslations('editor');

  const [status, setStatus] = useState<CollabStatus>('connecting');
  const [isSynced, setIsSynced] = useState(false);
  const [provider, setProvider] = useState<CollabProvider | null>(null);
  const [tokenError, setTokenError] = useState<unknown>(null);

  const ydoc = useMemo(() => new Y.Doc(), []);

  // Derive color from username - matches Avatar gradient
  const user = useMemo<CollabUser>(() => {
    const { hex } = getAvatarColorForString(userName);
    return { name: userName, color: hex };
  }, [userName]);

  useEffect(() => {
    let isCancelled = false;
    let newProvider: CollabProvider | null = null;

    const handlers: ProviderHandlers = {
      setStatus,
      setIsSynced,
      onTokenRejectedRepeatedly: () => toast.error(t('reconnectError')),
    };

    getToken().then(
      (firstToken) => {
        if (isCancelled) {
          return;
        }

        // The first token is fresh: hand it to the provider's first connect
        // instead of fetching another one.
        let unusedToken: string | null = firstToken.token;
        const getProviderToken = async () => {
          if (unusedToken !== null) {
            const token = unusedToken;
            unusedToken = null;
            return token;
          }

          const { token } = await getToken();
          return token;
        };

        const options = {
          docId,
          ydoc,
          getToken: getProviderToken,
          handlers,
        };

        newProvider =
          firstToken.backend === 'tiptap'
            ? createTiptapProvider(options)
            : createHocuspocusProvider(options);

        setProvider(newProvider);
      },
      (error: unknown) => {
        if (isCancelled) {
          return;
        }

        // No safe default: a guessed backend could open an empty copy of the
        // document on the other server.
        logger.error('Failed to get the collaboration token', {
          error,
          context: 'useTiptapCollab',
          docId,
        });
        setStatus('disconnected');
        setTokenError(error);
      },
    );

    return () => {
      isCancelled = true;
      newProvider?.destroy();
      setProvider(null);
    };
  }, [docId, getToken, t, ydoc]);

  // Update awareness when user info changes
  useEffect(() => {
    if (provider && status === 'connected') {
      provider.setAwarenessField('user', user);
    }
  }, [provider, user, status]);

  if (tokenError) {
    throw tokenError;
  }

  return {
    ydoc,
    provider,
    status,
    isSynced,
    isConnected: status === 'connected',
    user,
  };
}

interface ProviderHandlers {
  setStatus: (status: CollabStatus) => void;
  setIsSynced: (isSynced: boolean) => void;
  onTokenRejectedRepeatedly: () => void;
}

interface CreateProviderOptions {
  docId: string;
  ydoc: Y.Doc;
  getToken: () => Promise<string>;
  handlers: ProviderHandlers;
}

/** Initialize TipTap Cloud collaboration provider. */
function createTiptapProvider({
  docId,
  ydoc,
  getToken,
  handlers: { setStatus, setIsSynced, onTokenRejectedRepeatedly },
}: CreateProviderOptions): TiptapCollabProvider | null {
  const appId = process.env.NEXT_PUBLIC_TIPTAP_APP_ID;
  if (!appId) {
    logger.error('NEXT_PUBLIC_TIPTAP_APP_ID not set', {
      context: 'useTiptapCollab',
    });
    setStatus('disconnected');
    return null;
  }

  // Tiptap keeps the socket open after rejecting a token, and `connect()` is
  // a no-op until the close handler runs; reconnect starts in `onDisconnect`.
  let rejections = 0;
  let reconnectAfterClose = false;

  const newProvider = new TiptapCollabProvider({
    name: docId,
    appId,
    token: getToken,
    document: ydoc,
    onConnect: () => {
      setStatus('connected');
    },
    onAuthenticated: () => {
      rejections = 0;
    },
    onDisconnect: () => {
      setStatus('disconnected');
      setIsSynced(false);

      if (reconnectAfterClose) {
        reconnectAfterClose = false;
        void newProvider.connect();
      }
    },
    onSynced: () => {
      setIsSynced(true);
    },
    onAuthenticationFailed: () => {
      rejections += 1;

      if (rejections < MAX_TOKEN_REJECTIONS) {
        reconnectAfterClose = true;
      } else {
        logger.warn('Tiptap collaboration rejected the token repeatedly', {
          context: 'useTiptapCollab',
          docId,
        });
        onTokenRejectedRepeatedly();
      }

      newProvider.disconnect();
    },
  });

  return newProvider;
}

/** Initialize the provider for our Hocuspocus collaboration server. */
function createHocuspocusProvider({
  docId,
  ydoc,
  getToken,
  handlers: { setStatus, setIsSynced, onTokenRejectedRepeatedly },
}: CreateProviderOptions): HocuspocusProvider | null {
  const url = process.env.NEXT_PUBLIC_HOCUSPOCUS_URL;
  if (!url) {
    logger.error('NEXT_PUBLIC_HOCUSPOCUS_URL not set', {
      context: 'useTiptapCollab',
    });
    setStatus('disconnected');
    return null;
  }

  // Hocuspocus keeps the socket open after rejecting a token, so a retry
  // re-sends a fresh token on it instead of reconnecting.
  let rejections = 0;

  const newProvider = new HocuspocusProvider({
    url,
    name: docId,
    token: getToken,
    document: ydoc,
    onConnect: () => {
      setStatus('connected');
    },
    onAuthenticated: () => {
      rejections = 0;
    },
    onDisconnect: () => {
      setStatus('disconnected');
      setIsSynced(false);
    },
    onSynced: () => {
      setIsSynced(true);
    },
    onAuthenticationFailed: () => {
      rejections += 1;

      if (rejections < MAX_TOKEN_REJECTIONS) {
        void newProvider.authenticate();
        return;
      }

      logger.warn('Collaboration server rejected the token repeatedly', {
        context: 'useTiptapCollab',
        docId,
      });
      onTokenRejectedRepeatedly();
      newProvider.disconnect();
    },
  });

  return newProvider;
}
