'use client';

import { HocuspocusProvider } from '@hocuspocus/provider';
import { logger } from '@op/logging/client';
import { toast } from '@op/sense/Toast';
import { getAvatarColorForString } from '@op/styles/constants';
import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';

import { useTranslations } from '@/lib/i18n';

export type CollabStatus = 'connecting' | 'connected' | 'disconnected';

/** The first rejection is a normal token expiry. */
const MAX_TOKEN_REJECTIONS = 3;

export interface CollabUser {
  name: string;
  color: string;
}

export interface UseTiptapCollabOptions {
  docId: string;
  /** Called on every connect; must be referentially stable. */
  getToken: () => Promise<string>;
  /** User's display name for the collaboration cursor */
  userName?: string;
}

export interface UseTiptapCollabReturn {
  ydoc: Y.Doc;
  provider: HocuspocusProvider | null;
  status: CollabStatus;
  isSynced: boolean;
  isConnected: boolean;
  /** User object with assigned color for this session */
  user: CollabUser;
}

/** Initialize the Hocuspocus collaboration provider. */
export function useTiptapCollab({
  docId,
  getToken,
  userName = 'Anonymous',
}: UseTiptapCollabOptions): UseTiptapCollabReturn {
  const t = useTranslations('editor');

  const [status, setStatus] = useState<CollabStatus>('connecting');
  const [isSynced, setIsSynced] = useState(false);
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);

  const ydoc = useMemo(() => new Y.Doc(), []);

  // Derive color from username - matches Avatar gradient
  const user = useMemo<CollabUser>(() => {
    const { hex } = getAvatarColorForString(userName);
    return { name: userName, color: hex };
  }, [userName]);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_HOCUSPOCUS_URL;
    if (!url) {
      logger.error('NEXT_PUBLIC_HOCUSPOCUS_URL not set', {
        context: 'useTiptapCollab',
      });
      setStatus('disconnected');
      return;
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
        toast.error(t('reconnectError'));
        newProvider.disconnect();
      },
    });

    setProvider(newProvider);
    return () => {
      newProvider.destroy();
      setProvider(null);
    };
  }, [docId, getToken, t, ydoc]);

  // Update awareness when user info changes
  useEffect(() => {
    if (provider && status === 'connected') {
      provider.setAwarenessField('user', user);
    }
  }, [provider, user, status]);

  return {
    ydoc,
    provider,
    status,
    isSynced,
    isConnected: status === 'connected',
    user,
  };
}
