// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../lib/i18n/dictionaries/en.json';
import { DuplicateProcessModal } from './DuplicateProcessModal';

const { duplication, router } = vi.hoisted(() => ({
  duplication: {
    hook: { onSuccess: (_duplicate: { slug: string }) => {} },
  },
  router: { push: vi.fn() },
}));

vi.mock('@op/api/client', () => ({
  trpc: {
    useUtils: () => ({
      decision: { listDecisionProfiles: { invalidate: vi.fn() } },
    }),
    decision: {
      duplicateInstance: {
        useMutation: (hook: typeof duplication.hook) => {
          duplication.hook = hook;
          return { mutate: vi.fn(), isPending: false };
        },
      },
    },
  },
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => router,
}));

vi.mock('@op/sense/Toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/components/decisions/StewardSelect', () => ({
  StewardSelect: () => null,
}));

const source = {
  name: 'Spring grants',
  processInstance: { id: 'instance-1', name: 'Spring grants', steward: null },
};

beforeEach(() => {
  router.push.mockReset();
});

afterEach(cleanup);

describe('DuplicateProcessModal', () => {
  it('sends the copy to the drafts list by default', () => {
    renderModal();

    duplication.hook.onSuccess({ slug: 'copy' });

    expect(router.push).toHaveBeenCalledWith('/decisions?tab=drafts');
  });

  it('sends the copy where the caller asks, by its own slug', () => {
    renderModal((slug) => `/decisions/${slug}/manage`);

    duplication.hook.onSuccess({ slug: 'copy' });

    expect(router.push).toHaveBeenCalledWith('/decisions/copy/manage');
  });
});

function renderModal(getDestination?: (slug: string) => string) {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DuplicateProcessModal
        item={source}
        onClose={() => {}}
        getDestination={getDestination}
      />
    </NextIntlClientProvider>,
  );
}
