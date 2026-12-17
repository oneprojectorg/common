'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useMaybeUser } from '@/utils/UserProvider';
import { trpc } from '@op/api/client';
import type { ProfileInvite } from '@op/api/encoders';
import { PAGE_LIMIT, type ProfileUser, hasEmail } from '@op/common/client';
import { logger } from '@op/logging/client';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { ProfileItem } from '@op/sense/ProfileItem';
import { Skeleton } from '@op/sense/Skeleton';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  Suspense,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { LuEllipsisVertical, LuTrash2 } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import {
  type InviteOption,
  InviteePicker,
  useInviteeSearch,
} from './InviteePicker';
import {
  canRemoveAdmin,
  findAdminRole,
  getAdminPickAction,
  getAdminRemoveAction,
} from './processAdminActions';

interface ProcessAdminsPanelProps {
  profileId: string;
}

type AvatarProfile = ComponentProps<typeof ProfileAvatar>['profile'];

// profile.invite allows 10 calls a minute, and each invited person is one call.
const MAX_ADMINS_PER_ADD = 10;

interface PendingAdmin {
  /** The picked email, lowercased. */
  key: string;
  name: string;
  row: PendingMember | PendingInvite;
}

interface PendingRemoval {
  id: string;
  name: string;
}

interface PendingMember {
  list: 'admins';
  member: ProfileUser;
}

interface PendingInvite {
  list: 'invites';
  option: InviteOption;
  movedInvite?: ProfileInvite;
  isLookingUp?: boolean;
}

export function ProcessAdminsPanel({ profileId }: ProcessAdminsPanelProps) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => (
          <p role="alert" className="text-sm text-muted-foreground">
            {t('adminsLoadError')}
          </p>
        ),
      }}
    >
      <Suspense fallback={<ProcessAdminsPanelSkeleton />}>
        <ProcessAdminsPanelSuspense profileId={profileId} />
      </Suspense>
    </APIErrorBoundary>
  );
}

function ProcessAdminsPanelSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}

function ProcessAdminsPanelSuspense({ profileId }: ProcessAdminsPanelProps) {
  const t = useTranslations('decisions.processAdmin');
  const [roles] = trpc.profile.listRoles.useSuspenseQuery({
    profileId,
    zoneName: 'decisions',
  });
  const adminRole = findAdminRole(roles.items);

  if (!adminRole) {
    return (
      <p className="text-sm text-muted-foreground">{t('adminRoleMissing')}</p>
    );
  }

  return <AdminsList profileId={profileId} roleId={adminRole.id} />;
}

function AdminsList({
  profileId,
  roleId,
}: {
  profileId: string;
  roleId: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const [[{ items: admins }, allInvites]] = trpc.useSuspenseQueries((t) => [
    t.profile.listUsers({ profileId, roleId, limit: PAGE_LIMIT.max }),
    t.profile.listProfileInvites({ profileId }),
  ]);
  const [pendingAdmins, setPendingAdmins] = useState<PendingAdmin[]>([]);
  const [removals, setRemovals] = useState<PendingRemoval[]>([]);
  const pickerInputRef = useRef<HTMLInputElement>(null);
  const focusPicker = () => pickerInputRef.current?.focus();
  const adminInvites = useMemo(
    () => allInvites.items.filter((invite) => invite.accessRoleId === roleId),
    [allInvites, roleId],
  );
  const confirmedEmails = useMemo(
    () =>
      new Set([
        ...admins.filter(hasEmail).map((admin) => admin.email.toLowerCase()),
        ...adminInvites.map((invite) => invite.email.toLowerCase()),
      ]),
    [admins, adminInvites],
  );
  // A confirmed row can land before its grant settles; never show both.
  const unconfirmed = pendingAdmins.filter(
    ({ key }) => !confirmedEmails.has(key),
  );
  const pendingMembers = unconfirmed
    .flatMap(({ key, row }) =>
      row.list === 'admins' ? [{ key, member: row.member }] : [],
    )
    .sort((a, b) => compareMembers(a.member, b.member));
  const pendingInvites = unconfirmed
    .flatMap(({ key, row }) =>
      row.list === 'invites' ? [{ key, ...row }] : [],
    )
    .sort((a, b) => inServerOrder(a.key, b.key));
  const takenEmails = useMemo(
    () => new Set([...confirmedEmails, ...pendingAdmins.map(({ key }) => key)]),
    [confirmedEmails, pendingAdmins],
  );

  const invite = trpc.profile.invite.useMutation();
  const promote = trpc.profile.updateUserRoles.useMutation();
  const moveInvite = trpc.profile.updateProfileInvite.useMutation();

  const handlePick = async (option: InviteOption) => {
    const key = option.email.toLowerCase();
    const showPending = (row: PendingAdmin['row']) =>
      setPendingAdmins((current) =>
        current.map((pending) =>
          pending.key === key ? { ...pending, row } : pending,
        ),
      );
    const name = option.name;
    let failureMessage = t.rich('adminAddFailed', { name, bdi });
    setPendingAdmins((current) => [
      ...current,
      { key, name, row: { list: 'invites', option, isLookingUp: true } },
    ]);

    try {
      // A member already in the process is promoted, not invited again; the
      // lookup asks the server, since a process can outgrow one page of members.
      const { items: matches } = await utils.client.profile.listUsers.query({
        profileId,
        query: option.email,
        limit: PAGE_LIMIT.max,
      });
      const action = getAdminPickAction({
        option,
        members: matches,
        invites: allInvites.items,
        roleId,
      });
      switch (action.kind) {
        case 'promote':
          showPending({ list: 'admins', member: action.member });
          await promote.mutateAsync({
            profileUserId: action.member.id,
            roleIds: action.roleIds,
          });
          toast.success(t.rich('adminAdded', { name, bdi }));
          break;
        case 'moveInvite':
          showPending({ list: 'invites', option, movedInvite: action.invite });
          await moveInvite.mutateAsync({
            inviteId: action.invite.id,
            accessRoleId: roleId,
          });
          // A draft holds back a non-admin invite until publish, and moving it does not send it.
          toast.success(
            t.rich(
              action.invite.notifiedAt
                ? 'inviteMovedToAdmin'
                : 'queuedInviteMovedToAdmin',
              { email: option.email, bdi },
            ),
          );
          break;
        case 'invite': {
          failureMessage = t.rich('inviteFailed', { email: option.email, bdi });
          showPending({ list: 'invites', option });
          const result = await invite.mutateAsync({
            profileId,
            invitations: [{ email: action.email, roleId }],
          });
          if (
            result.details.failed.some(
              (failure) => failure.code === 'anonymousParticipant',
            )
          ) {
            toast.error(
              t.rich('inviteAnonymousParticipant', {
                email: option.email,
                bdi,
              }),
            );
          } else if (result.details.failed.length > 0) {
            toast.error(t.rich('inviteFailed', { email: option.email, bdi }));
          } else {
            toast.success(t.rich('inviteSent', { email: option.email, bdi }));
          }
        }
      }
      // Hold the pending row until the lists carry the confirmed one.
      await refreshAdminLists(utils, profileId);
    } catch (error) {
      logger.error('Process admin grant failed', { error });
      toast.error(failureMessage);
    } finally {
      setPendingAdmins((current) =>
        current.filter((pending) => pending.key !== key),
      );
    }
  };

  const startRemoval = (removal: PendingRemoval) => {
    setRemovals((current) => [...current, removal]);
    return () =>
      setRemovals((current) => current.filter(({ id }) => id !== removal.id));
  };
  const isRemoving = (id: string) =>
    removals.some((removal) => removal.id === id);
  const countAdminsKept = (adminId: string) =>
    admins.filter(({ id }) => id === adminId || !isRemoving(id)).length;

  return (
    <div className="flex flex-col gap-4">
      <p role="status" aria-live="polite" className="sr-only">
        {pendingAdmins.map(({ key, name }) => (
          <span key={key}>{t.rich('addingAdminStatus', { name, bdi })} </span>
        ))}
        {removals.map(({ id, name }) => (
          <span key={id}>{t.rich('removingAdminStatus', { name, bdi })} </span>
        ))}
      </p>
      <PersonOrEmailPicker
        inputRef={pickerInputRef}
        takenEmails={takenEmails}
        onAdd={(options) => {
          for (const option of options) {
            void handlePick(option);
          }
        }}
      />
      <ul className="flex flex-col divide-y border-t">
        {slotPending(admins, pendingMembers, (pending, admin) =>
          compareMembers(pending.member, admin),
        ).map((row) =>
          'confirmed' in row ? (
            <AdminRow
              key={row.confirmed.id}
              admin={row.confirmed}
              profileId={profileId}
              roleId={roleId}
              adminCount={countAdminsKept(row.confirmed.id)}
              isRemoving={isRemoving(row.confirmed.id)}
              startRemoval={startRemoval}
              onRemoved={focusPicker}
            />
          ) : (
            <PendingMemberRow
              key={row.pending.key}
              member={row.pending.member}
            />
          ),
        )}
        {slotPending(adminInvites, pendingInvites, (pending, confirmed) =>
          inServerOrder(pending.key, confirmed.email),
        ).map((row) =>
          'confirmed' in row ? (
            <InviteRow
              key={row.confirmed.id}
              invite={row.confirmed}
              profileId={profileId}
              isRemoving={isRemoving(row.confirmed.id)}
              startRemoval={startRemoval}
              onRemoved={focusPicker}
            />
          ) : (
            <PendingInviteRow key={row.pending.key} pending={row.pending} />
          ),
        )}
      </ul>
    </div>
  );
}

function slotPending<Confirmed, Pending>(
  confirmed: Confirmed[],
  pending: Pending[],
  compare: (pending: Pending, confirmed: Confirmed) => number,
) {
  const rows: ({ confirmed: Confirmed } | { pending: Pending })[] =
    confirmed.map((row) => ({ confirmed: row }));
  for (const row of pending) {
    const at = rows.findIndex(
      (other) => 'confirmed' in other && compare(row, other.confirmed) < 0,
    );
    rows.splice(at === -1 ? rows.length : at, 0, { pending: row });
  }
  return rows;
}

const inServerOrder = (a: string, b: string) => a.localeCompare(b, 'en');

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

async function refreshAdminLists(
  utils: ReturnType<typeof trpc.useUtils>,
  profileId: string,
) {
  try {
    await Promise.all([
      utils.profile.listUsers.invalidate({ profileId }),
      utils.profile.listProfileInvites.invalidate({ profileId }),
    ]);
  } catch (error) {
    logger.error('Process admin lists refresh failed', { error });
  }
}

const isFocusStranded = (control: HTMLElement | null) => {
  const focused = document.activeElement;
  return (
    !focused ||
    focused === document.body ||
    !focused.isConnected ||
    focused === control
  );
};

const compareMembers = (a: ProfileUser, b: ProfileUser) =>
  inServerOrder(a.name ?? '', b.name ?? '') ||
  inServerOrder(a.email ?? '', b.email ?? '');

function PersonOrEmailPicker({
  inputRef,
  takenEmails,
  onAdd,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  takenEmails: Set<string>;
  onAdd: (options: InviteOption[]) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const inputId = useId();
  const hintId = useId();
  const [staged, setStaged] = useState<InviteOption[]>([]);
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const unavailable = useMemo(
    () => new Set([...takenEmails, ...staged.map((option) => option.value)]),
    [takenEmails, staged],
  );
  const search = useInviteeSearch({ typed, unavailable });
  const { isFetching, isError, isAwaitingResults } = search;
  const isFull = staged.length >= MAX_ADMINS_PER_ADD;
  const options = isFull ? [] : search.options;
  const typedOption = isFull ? undefined : search.typedOption;
  // A staged person can become an admin elsewhere before Add.
  const toAdd = [...staged, ...(typedOption ? [typedOption] : [])].filter(
    (option) => !takenEmails.has(option.value),
  );

  let hint: ReactNode = t('adminAddHint');
  if (isFull) {
    hint = t('phaseInviteLimit', { count: MAX_ADMINS_PER_ADD });
  } else if (typed.length >= 2 && options.length === 0) {
    if (isError) {
      hint = t('adminSearchError');
    } else if (!isFetching && !isAwaitingResults) {
      hint = tShared('No results');
    }
  }

  const handleAdd = () => {
    if (toAdd.length === 0) {
      return;
    }
    onAdd(toAdd);
    setStaged([]);
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <Field>
      <FieldLabel htmlFor={inputId}>{t('adminAddLabel')}</FieldLabel>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <InviteePicker
            options={options}
            picked={staged}
            onPickedChange={(next) =>
              setStaged(next.slice(0, MAX_ADMINS_PER_ADD))
            }
            query={query}
            onQueryChange={setQuery}
            unavailable={unavailable}
            placeholder={t('adminAddPlaceholder')}
            onOpenChange={(open, { reason }) => {
              // Closing the results clears the input; keep a typed email for Add.
              if (
                !open &&
                typedOption &&
                (reason === 'focus-out' || reason === 'outside-press')
              ) {
                setStaged((current) => [...current, typedOption]);
              }
            }}
            inputRef={inputRef}
            inputId={inputId}
            inputDescriptionId={hintId}
          />
        </div>
        <Button
          className="h-12.5"
          disabled={toAdd.length === 0}
          onClick={handleAdd}
        >
          {tShared('Add')}
        </Button>
      </div>
      <FieldDescription id={hintId} aria-live="polite">
        {hint}
      </FieldDescription>
    </Field>
  );
}

function AdminRow({
  admin,
  profileId,
  roleId,
  adminCount,
  isRemoving,
  startRemoval,
  onRemoved,
}: {
  admin: ProfileUser;
  profileId: string;
  roleId: string;
  adminCount: number;
  isRemoving: boolean;
  startRemoval: (removal: PendingRemoval) => () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const user = useMaybeUser();
  const display = getMemberDisplay(admin, t('unnamedAdmin'));
  const { name } = display;
  const isSelf =
    (admin.profile?.id !== undefined && admin.profile.id === user?.profileId) ||
    (hasEmail(admin) &&
      admin.email.toLowerCase() === user?.email?.toLowerCase());

  const demote = trpc.profile.updateUserRoles.useMutation();
  const removeUser = trpc.profile.removeUser.useMutation();
  const { triggerRef, remove } = usePendingRemoval({
    profileId,
    failureLog: 'Process admin removal failed',
    successMessage: t.rich('adminRemoved', { name, bdi }),
    startRemoval: () => startRemoval({ id: admin.id, name }),
    onRemoved,
    run: () => {
      const action = getAdminRemoveAction({ admin, roleId });
      return action.kind === 'demote'
        ? demote.mutateAsync({
            profileUserId: action.profileUserId,
            roleIds: action.roleIds,
          })
        : removeUser.mutateAsync({ profileUserId: action.profileUserId });
    },
  });

  let action: ReactNode = null;
  if (isSelf) {
    action = <Badge variant="secondary">{t('youBadge')}</Badge>;
  } else if (canRemoveAdmin({ admin, adminCount })) {
    action = (
      <RemoveMenu
        triggerRef={triggerRef}
        label={t('manageAdminLabel', { name })}
        disabled={isRemoving}
        onRemove={remove}
      />
    );
  }

  return (
    <AdminListRow
      {...display}
      state={isRemoving ? 'removing' : undefined}
      action={action}
    />
  );
}

function PendingMemberRow({ member }: { member: ProfileUser }) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <AdminListRow
      {...getMemberDisplay(member, t('unnamedAdmin'))}
      state="adding"
    />
  );
}

function PendingInviteRow({ pending }: { pending: PendingInvite }) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');
  const { option, movedInvite, isLookingUp } = pending;
  const invitee =
    movedInvite?.inviteeProfile ??
    (option.kind === 'person' ? option.result : undefined);

  return (
    <AdminListRow
      {...getInviteDisplay(invitee, option.email)}
      description={
        isLookingUp ? t('addingAdminLabel') : tDecisions('invitedStatus')
      }
      state="adding"
    />
  );
}

function InviteRow({
  invite,
  profileId,
  isRemoving,
  startRemoval,
  onRemoved,
}: {
  invite: ProfileInvite;
  profileId: string;
  isRemoving: boolean;
  startRemoval: (removal: PendingRemoval) => () => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');
  const display = getInviteDisplay(invite.inviteeProfile, invite.email);
  const { name } = display;

  const deleteInvite = trpc.profile.deleteProfileInvite.useMutation();
  const { triggerRef, remove } = usePendingRemoval({
    profileId,
    failureLog: 'Process admin invite removal failed',
    successMessage: t.rich('adminInviteWithdrawn', { name, bdi }),
    startRemoval: () => startRemoval({ id: invite.id, name }),
    onRemoved,
    run: () => deleteInvite.mutateAsync({ inviteId: invite.id }),
  });

  return (
    <AdminListRow
      {...display}
      description={tDecisions('invitedStatus')}
      state={isRemoving ? 'removing' : undefined}
      action={
        <RemoveMenu
          triggerRef={triggerRef}
          label={t('manageAdminLabel', { name })}
          disabled={isRemoving}
          onRemove={remove}
        />
      }
    />
  );
}

function AdminListRow({
  name,
  profile,
  description,
  state,
  action,
}: {
  name: string;
  profile: AvatarProfile;
  description?: string;
  state?: 'adding' | 'removing';
  action?: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');
  const isBusy = state !== undefined;

  return (
    <li
      aria-busy={isBusy}
      className="flex items-center justify-between gap-3 py-3"
    >
      <div className={cn('min-w-0', isBusy && 'opacity-50')}>
        <ProfileItem
          avatar={
            <ProfileAvatar
              profile={profile}
              withLink={false}
              alt=""
              className="size-8 shrink-0"
            />
          }
          title={name}
          description={
            state === 'removing' ? t('removingAdminLabel') : description
          }
        />
      </div>
      {action}
      {state === 'adding' ? (
        <span className="sr-only">{t('addingAdminLabel')}</span>
      ) : null}
    </li>
  );
}

function getMemberDisplay(member: ProfileUser, unnamed: string) {
  const name = member.profile?.name || member.name || member.email || unnamed;
  return {
    name,
    profile: { ...member.profile, name, email: member.email },
    description: member.profile?.name ? (member.email ?? undefined) : undefined,
  };
}

function getInviteDisplay(invitee: AvatarProfile, email: string) {
  return { name: invitee?.name || email, profile: invitee ?? { email } };
}

function usePendingRemoval({
  profileId,
  failureLog,
  successMessage,
  startRemoval,
  onRemoved,
  run,
}: {
  profileId: string;
  failureLog: string;
  successMessage: ReactNode;
  startRemoval: () => () => void;
  onRemoved: () => void;
  run: () => Promise<unknown>;
}) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const triggerRef = useRef<HTMLButtonElement>(null);

  const remove = async () => {
    const endRemoval = startRemoval();
    let removed = false;
    try {
      await run();
      removed = true;
    } catch (error) {
      logger.error(failureLog, { error });
      toast.error(t('removeAdminError'));
    }
    if (removed) {
      await refreshAdminLists(utils, profileId);
      toast.success(successMessage);
    }

    const restoreFocus = isFocusStranded(triggerRef.current);
    flushSync(endRemoval);
    if (!restoreFocus) {
      return;
    }
    if (removed) {
      onRemoved();
    } else {
      triggerRef.current?.focus();
    }
  };

  return { triggerRef, remove: () => void remove() };
}

function RemoveMenu({
  triggerRef,
  label,
  disabled,
  onRemove,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>;
  label: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const tShared = useTranslations();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={triggerRef}
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
          />
        }
      >
        <LuEllipsisVertical className="size-4" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="bottom" align="end">
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <LuTrash2 className="size-4" aria-hidden />
          {tShared('Remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
