// @vitest-environment jsdom
import type { AppRouter } from '@op/api';
import { trpc } from '@op/api/client';
import type { Post } from '@op/api/encoders';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { NextIntlClientProvider } from 'next-intl';
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../lib/i18n/dictionaries/en.json';
import { ProjectUpdateReplies } from './ProjectUpdateReplies';

const { toast } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

vi.mock('@op/sense/Toast', () => ({ toast }));

vi.mock('@/utils/UserProvider', () => ({
  useUser: () => ({
    user: {
      currentProfileId: 'viewer-profile',
      currentProfile: { id: 'viewer-profile', name: 'Ada' },
      isAnonymous: false,
    },
    getPermissionsForProfile: () => ({ profile: { admin: false } }),
  }),
}));

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/components/OrganizationAvatar', () => ({
  OrganizationAvatar: () => null,
}));

const POST_ID = '00000000-0000-4000-8000-000000000001';

const makeReply = ({
  id,
  content,
  profileId = `${id}-profile`,
}: {
  id: string;
  content: string;
  profileId?: string;
}) => ({
  id,
  content,
  createdAt: new Date().toISOString(),
  parentPostId: POST_ID,
  profileId,
  profile: { id: profileId, name: `Author of ${id}` },
});

const server = {
  replies: [] as Array<ReturnType<typeof makeReply>>,
  replyListRequests: 0,
  createdInputs: [] as unknown[],
  deletedInputs: [] as unknown[],
  isCreateFailing: false,
};

const serverLink: TRPCLink<AppRouter> =
  () =>
  ({ op }) =>
    observable((observer) => {
      const answer = (data: unknown) => {
        observer.next({ result: { type: 'data', data } });
        observer.complete();
      };

      const timer = setTimeout(() => {
        if (op.path === 'posts.getPosts') {
          server.replyListRequests += 1;
          answer({ items: server.replies });
          return;
        }
        if (op.path === 'posts.createPost') {
          server.createdInputs.push(op.input);
          if (server.isCreateFailing) {
            observer.error(TRPCClientError.from(new Error('Server error')));
            return;
          }
          const reply = makeReply({ id: 'reply-new', content: 'Thank you!' });
          server.replies = [reply, ...server.replies];
          answer(reply);
          return;
        }
        if (op.path === 'organization.deletePost') {
          server.deletedInputs.push(op.input);
          answer({ success: true });
          return;
        }
        if (op.path === 'posts.listProfilePosts') {
          answer({ items: [], next: null });
          return;
        }
        observer.error(
          TRPCClientError.from(new Error(`Unexpected call: ${op.path}`)),
        );
      }, 5);

      return () => clearTimeout(timer);
    });

const makePost = (commentCount: number): Post => ({
  id: POST_ID,
  content: 'The beds are in.',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  deletedAt: null,
  profile: null,
  profileId: null,
  parentPostId: null,
  rootProfileId: null,
  rootPostId: null,
  attachments: [],
  likeCount: 0,
  userHasLiked: false,
  likeUsers: [],
  commentCount,
  childPosts: null,
  parentPost: null,
});

let lastQueryClient: QueryClient | undefined;

const STEWARD = {
  id: '00000000-0000-4000-8000-000000000009',
  name: 'Garden Club',
  slug: 'garden-club',
  bio: null,
  avatarImage: null,
};

const renderReplies = (
  commentCount: number,
  canModerate = false,
  replyAuthor?: typeof STEWARD,
  searchParams = '',
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  lastQueryClient = queryClient;
  const trpcClient = trpc.createClient({ links: [serverLink] });

  return render(
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
          <ProjectUpdateReplies
            post={makePost(commentCount)}
            canModerate={canModerate}
            replyAuthor={replyAuthor}
          />
        </NextIntlClientProvider>
      </QueryClientProvider>
    </trpc.Provider>,
    { wrapper: withNuqsTestingAdapter({ searchParams }) },
  );
};

describe('ProjectUpdateReplies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server.replies = [
      makeReply({ id: 'reply-2', content: 'Can I help on Saturday?' }),
      makeReply({ id: 'reply-1', content: 'Great news.' }),
    ];
    server.replyListRequests = 0;
    server.createdInputs = [];
    server.deletedInputs = [];
    server.isCreateFailing = false;
  });

  afterEach(cleanup);

  it('keeps the thread closed and fetches nothing until the toggle opens it', async () => {
    renderReplies(2);

    const toggle = screen.getByRole('button', { name: '2 replies' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Great news.')).toBeNull();
    expect(server.replyListRequests).toBe(0);

    await userEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByText('Great news.')).toBeTruthy();
    expect(screen.getByText('Can I help on Saturday?')).toBeTruthy();
    expect(screen.getByText('Author of reply-1')).toBeTruthy();
    expect(screen.getAllByText('Today')).toHaveLength(2);

    await userEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Great news.')).toBeNull();
  });

  it('opens the thread and scrolls to it when the link names the update', async () => {
    // jsdom does not lay out, so it has no scrollIntoView.
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    renderReplies(2, false, undefined, `?update=${POST_ID}`);

    expect(
      screen
        .getByRole('button', { name: '2 replies' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
    expect(await screen.findByText('Great news.')).toBeTruthy();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('keeps the thread closed when the link names another update', () => {
    renderReplies(2, false, undefined, '?update=another-update');

    expect(
      screen
        .getByRole('button', { name: '2 replies' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('opens the thread and focuses the reply field on Reply', async () => {
    renderReplies(2);

    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));

    const field = screen.getByRole('textbox', { name: 'Reply' });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('placeholder')).toBe(
      'Ask a question or leave a note',
    );
    expect(
      screen
        .getByRole('button', { name: '2 replies' })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('posts a reply to the update and shows it in the thread', async () => {
    renderReplies(2);

    await userEvent.click(screen.getByRole('button', { name: '2 replies' }));
    await screen.findByText('Great news.');
    const form = screen.getByRole('textbox', { name: 'Reply' }).closest('form');
    if (!form) {
      throw new Error('The reply field is not in a form');
    }

    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reply' }),
      '  Thank you!  ',
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Reply' }));

    expect(await screen.findByText('Thank you!')).toBeTruthy();
    expect(server.createdInputs).toEqual([
      expect.objectContaining({
        content: 'Thank you!',
        parentPostId: POST_ID,
        authorProfileId: undefined,
      }),
    ]);
    expect(screen.getByRole('textbox', { name: 'Reply' })).toHaveProperty(
      'value',
      '',
    );
  });

  it('replies as the steward organization it is given, and says so on the avatar', async () => {
    renderReplies(0, false, STEWARD);

    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const field = screen.getByRole('textbox', { name: 'Reply' });
    const form = field.closest('form');
    if (!form) {
      throw new Error('The reply field is not in a form');
    }
    expect(within(form).getByTitle('Posting as Garden Club')).toBeTruthy();

    await userEvent.type(field, 'We can help.');
    await userEvent.click(within(form).getByRole('button', { name: 'Reply' }));

    await vi.waitFor(() =>
      expect(server.createdInputs).toEqual([
        expect.objectContaining({
          content: 'We can help.',
          parentPostId: POST_ID,
          authorProfileId: STEWARD.id,
        }),
      ]),
    );
  });

  it('does not post an empty reply and keeps the focus on the field', async () => {
    renderReplies(0);

    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const field = screen.getByRole('textbox', { name: 'Reply' });
    const form = field.closest('form');
    if (!form) {
      throw new Error('The reply field is not in a form');
    }
    await userEvent.click(within(form).getByRole('button', { name: 'Reply' }));

    expect(server.createdInputs).toEqual([]);
    expect(document.activeElement).toBe(field);
  });

  it('keeps the text and shows a toast when the reply is not posted', async () => {
    server.isCreateFailing = true;
    renderReplies(0);

    await userEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const field = screen.getByRole('textbox', { name: 'Reply' });
    await userEvent.type(field, 'Thank you!');
    await userEvent.keyboard('{Enter}');

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The reply was not posted. Try again.',
      ),
    );
    expect(field).toHaveProperty('value', 'Thank you!');
  });

  it("offers Delete on another person's reply to a viewer who may moderate, and removes the reply", async () => {
    renderReplies(2, true);
    lastQueryClient?.setQueryData(
      [
        ['posts', 'listProfilePosts'],
        { input: { profileId: 'p' }, type: 'infinite' },
      ],
      { pages: [], pageParams: [] },
    );

    await userEvent.click(screen.getByRole('button', { name: '2 replies' }));
    await screen.findByText('Great news.');
    const [firstMenu] = screen.getAllByRole('button', { name: 'Post options' });
    if (!firstMenu) {
      throw new Error('The reply has no menu');
    }
    await userEvent.click(firstMenu);
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Delete' }),
    );

    await vi.waitFor(() =>
      expect(server.deletedInputs).toEqual([{ id: 'reply-2' }]),
    );
    expect(screen.queryByText('Can I help on Saturday?')).toBeNull();
    // The feed holds the reply count, so it reads the update again.
    await vi.waitFor(() =>
      expect(
        lastQueryClient
          ?.getQueryCache()
          .findAll({ queryKey: [['posts', 'listProfilePosts']] })
          .map((query) => query.state.isInvalidated),
      ).toEqual([true]),
    );
  });

  it("offers Delete only on the viewer's own reply to a viewer who may not moderate", async () => {
    server.replies = [
      makeReply({
        id: 'reply-2',
        content: 'Mine.',
        profileId: 'viewer-profile',
      }),
      makeReply({ id: 'reply-1', content: 'Great news.' }),
    ];
    renderReplies(2);

    await userEvent.click(screen.getByRole('button', { name: '2 replies' }));
    await screen.findByText('Great news.');
    const [ownMenu, otherMenu] = screen.getAllByRole('button', {
      name: 'Post options',
    });
    if (!ownMenu || !otherMenu) {
      throw new Error('A reply has no menu');
    }

    await userEvent.click(otherMenu);
    expect(
      await screen.findByRole('menuitem', { name: 'Report' }),
    ).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
    await userEvent.keyboard('{Escape}');

    await userEvent.click(ownMenu);
    expect(
      await screen.findByRole('menuitem', { name: 'Delete' }),
    ).toBeTruthy();
  });
});
