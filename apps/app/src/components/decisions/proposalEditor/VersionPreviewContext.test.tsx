// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CollabBackend } from '../../../hooks/useTiptapCollab';
import messages from '../../../lib/i18n/dictionaries/en.json';
import { CollaborativeDocProvider } from '../../collaboration/CollaborativeDocContext';
import {
  VersionPreviewProvider,
  useIsVersionHistoryAvailable,
  useOptionalVersionPreview,
} from './VersionPreviewContext';

const SAVED_VERSION = { version: 3, date: Date.UTC(2026, 11, 1) };

const { previewVersion, FakeTiptapCollabProvider, FakeHocuspocusProvider } =
  vi.hoisted(() => {
    const previewVersion = vi.fn();

    class FakeHocuspocusProvider {
      setAwarenessField() {}
      on() {}
      off() {}
      destroy() {}
    }

    class FakeTiptapCollabProvider extends FakeHocuspocusProvider {
      getVersions() {
        return [{ version: 3, date: Date.UTC(2026, 11, 1) }];
      }
      watchVersions() {}
      unwatchVersions() {}
      previewVersion(versionId: number) {
        previewVersion(versionId);
      }
    }

    return { previewVersion, FakeTiptapCollabProvider, FakeHocuspocusProvider };
  });

vi.mock('@tiptap-pro/provider', () => ({
  TiptapCollabProvider: FakeTiptapCollabProvider,
}));

vi.mock('hocuspocus-provider-v4', () => ({
  HocuspocusProvider: FakeHocuspocusProvider,
}));

function renderVersionHistory(backend: CollabBackend) {
  const getToken = async () => ({ token: 'token', backend });

  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CollaborativeDocProvider docId="proposal-doc" getToken={getToken}>
        <VersionPreviewProvider
          versionId={SAVED_VERSION.version}
          fragmentNames={['title']}
        >
          <VersionHistoryProbe />
        </VersionPreviewProvider>
      </CollaborativeDocProvider>
    </NextIntlClientProvider>,
  );
}

function VersionHistoryProbe() {
  const isAvailable = useIsVersionHistoryAvailable();
  const preview = useOptionalVersionPreview();

  return (
    <p data-testid="probe">
      {isAvailable ? 'available' : 'unavailable'}:
      {preview?.tiptapVersion?.version ?? 'none'}
    </p>
  );
}

beforeEach(() => {
  previewVersion.mockClear();
  vi.stubEnv('NEXT_PUBLIC_TIPTAP_APP_ID', 'tiptap-app');
  vi.stubEnv('NEXT_PUBLIC_HOCUSPOCUS_URL', 'ws://collab.test');
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe('VersionPreviewProvider', () => {
  it('offers version history and previews the selected version of a TipTap Cloud document', async () => {
    renderVersionHistory('tiptap');

    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe('available:3'),
    );
    expect(previewVersion).toHaveBeenCalledWith(SAVED_VERSION.version);
  });

  it('hides version history and previews nothing for a document of ours', async () => {
    renderVersionHistory('hocuspocus');

    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe('unavailable:none'),
    );
    expect(previewVersion).not.toHaveBeenCalled();
  });
});
