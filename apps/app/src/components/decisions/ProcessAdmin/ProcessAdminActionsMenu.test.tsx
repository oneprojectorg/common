// @vitest-environment jsdom
import type { ProcessInstance } from '@op/api/encoders';
import { ProcessStatus } from '@op/api/encoders';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { ProcessAdminActionsMenu } from './ProcessAdminActionsMenu';

const { deletion, router, toast, invalidateList } = vi.hoisted(() => {
  const deletion: {
    mutate: ReturnType<typeof vi.fn>;
    hook: {
      onSuccess: () => void;
      onError: (error: unknown) => void;
    };
    isPending: boolean;
    isSuccess: boolean;
  } = {
    mutate: vi.fn(),
    hook: { onSuccess: () => {}, onError: () => {} },
    isPending: false,
    isSuccess: false,
  };

  return {
    deletion,
    router: { replace: vi.fn() },
    toast: { success: vi.fn(), error: vi.fn() },
    invalidateList: vi.fn(),
  };
});

vi.mock('@op/api/client', () => ({
  isTRPCClientError: () => true,
  trpc: {
    useUtils: () => ({
      decision: {
        listDecisionProfiles: { invalidate: invalidateList },
      },
    }),
    decision: {
      deleteDecision: {
        useMutation: (hook: typeof deletion.hook) => {
          deletion.hook = hook;
          return {
            mutate: deletion.mutate,
            isPending: deletion.isPending,
            isSuccess: deletion.isSuccess,
          };
        },
      },
    },
  },
}));

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRouter: () => router,
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('../DuplicateProcessModal', () => ({
  DuplicateProcessModal: ({
    item,
    onClose,
    getDestination,
  }: {
    item: { name: string; processInstance: { id: string } };
    onClose: () => void;
    getDestination: (slug: string) => string;
  }) => (
    <div role="dialog" aria-label="Duplicate process">
      <p>
        Copying {item.name} ({item.processInstance.id}) to{' '}
        {getDestination('copy-slug')}
      </p>
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  ),
}));

beforeEach(() => {
  deletion.mutate.mockReset();
  deletion.hook = { onSuccess: () => {}, onError: () => {} };
  deletion.isPending = false;
  deletion.isSuccess = false;
  router.replace.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  invalidateList.mockReset();
});

afterEach(cleanup);

describe('ProcessAdminActionsMenu', () => {
  it('offers Duplicate and Delete draft on a draft', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await user.click(screen.getByRole('button', { name: 'Decision options' }));

    expect(
      await screen.findByRole('menuitem', { name: 'Duplicate' }),
    ).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete draft' })).toBeTruthy();
  });

  it.each([
    ProcessStatus.PUBLISHED,
    ProcessStatus.COMPLETED,
    ProcessStatus.CANCELLED,
  ])(
    'offers only Duplicate once the process has launched (%s)',
    async (status) => {
      const user = renderMenu({ status });

      await user.click(
        screen.getByRole('button', { name: 'Decision options' }),
      );

      expect(
        await screen.findByRole('menuitem', { name: 'Duplicate' }),
      ).toBeTruthy();
      expect(
        screen.queryByRole('menuitem', { name: 'Delete draft' }),
      ).toBeNull();
    },
  );

  it('renders nothing for someone who is not an admin of the process', () => {
    renderMenu({ status: ProcessStatus.DRAFT, admin: false });

    expect(
      screen.queryByRole('button', { name: 'Decision options' }),
    ).toBeNull();
  });

  it('opens the duplicate dialog for this process, bound for the copy’s admin page', async () => {
    const user = renderMenu({ status: ProcessStatus.PUBLISHED });

    await user.click(screen.getByRole('button', { name: 'Decision options' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Duplicate' }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Duplicate process',
    });
    expect(within(dialog).getByRole('paragraph').textContent).toBe(
      'Copying Spring grants (instance-1) to /decisions/copy-slug/manage',
    );

    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names the draft before deleting it, and deletes nothing on Keep draft', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);

    expect(
      screen.getByRole('alertdialog', { name: 'Delete Spring grants?' }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep draft' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(deletion.mutate).not.toHaveBeenCalled();
  });

  it('deletes the draft and leaves for the drafts list', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);
    await user.click(screen.getByRole('button', { name: 'Delete draft' }));

    expect(deletion.mutate).toHaveBeenCalledWith({ instanceId: 'instance-1' });
    deletion.hook.onSuccess();
    expect(toast.success).toHaveBeenCalledWith('Decision deleted successfully');
    expect(invalidateList).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/decisions?tab=drafts');
  });

  it('says so and stays when the delete fails', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);
    await user.click(screen.getByRole('button', { name: 'Delete draft' }));
    deletion.hook.onError({});

    expect(toast.error).toHaveBeenCalledWith('Failed to delete decision');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('shows the generic failure and stays on a server error other than a refusal', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);
    await user.click(screen.getByRole('button', { name: 'Delete draft' }));
    act(() => deletion.hook.onError({ data: { httpStatus: 500 } }));

    expect(toast.error).toHaveBeenCalledWith('Failed to delete decision');
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(invalidateList).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('says the process is no longer a draft and leaves when the server refuses the delete', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);
    await user.click(screen.getByRole('button', { name: 'Delete draft' }));
    act(() => deletion.hook.onError({ data: { httpStatus: 409 } }));

    expect(toast.error).toHaveBeenCalledWith(
      'This process is no longer a draft, so it can’t be deleted.',
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(invalidateList).toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/decisions');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('closes the confirmation once the process launches under it', async () => {
    const user = renderMenu({ status: ProcessStatus.DRAFT });

    await openDelete(user);
    user.rerenderWith(ProcessStatus.PUBLISHED);

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(deletion.mutate).not.toHaveBeenCalled();
  });

  it.each([
    { state: 'runs', isPending: true, isSuccess: false },
    { state: 'has succeeded', isPending: false, isSuccess: true },
  ])(
    'locks the confirmation once the delete $state',
    async ({ isPending, isSuccess }) => {
      deletion.isPending = isPending;
      deletion.isSuccess = isSuccess;
      const user = renderMenu({ status: ProcessStatus.DRAFT });

      await openDelete(user);
      const dialog = screen.getByRole('alertdialog');

      expect(within(dialog).getByText('Deleting...').getAttribute('role')).toBe(
        'status',
      );
      for (const button of within(dialog).getAllByRole('button')) {
        expect(button.hasAttribute('disabled')).toBe(true);
      }
      await user.keyboard('{Escape}');
      expect(screen.getByRole('alertdialog')).toBeTruthy();
    },
  );
});

function renderMenu({
  status,
  admin = true,
}: {
  status: ProcessInstance['status'];
  admin?: boolean;
}) {
  const { rerender } = render(menu({ status, admin }));

  return Object.assign(userEvent.setup(), {
    rerenderWith: (next: ProcessInstance['status']) =>
      rerender(menu({ status: next, admin })),
  });
}

function menu({
  status,
  admin,
}: {
  status: ProcessInstance['status'];
  admin: boolean;
}) {
  const instance = {
    id: 'instance-1',
    name: 'Spring grants',
    steward: null,
    status,
    access: {
      admin,
      delete: admin,
      update: admin,
      read: true,
      create: admin,
      inviteMembers: admin,
      review: false,
      submitProposals: false,
      vote: false,
      developProposals: false,
    },
  };

  return (
    <NextIntlClientProvider locale="en" messages={en}>
      <ProcessAdminActionsMenu name="Spring grants" instance={instance} />
    </NextIntlClientProvider>
  );
}

async function openDelete(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Decision options' }));
  await user.click(
    await screen.findByRole('menuitem', { name: 'Delete draft' }),
  );
  await screen.findByRole('alertdialog');
}
