'use client';

import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import { trpc } from '@op/api/client';
import type { NotificationEncoded } from '@op/api/encoders';
import { useRelativeTime } from '@op/hooks';
import { Avatar, AvatarFallback, AvatarImage } from '@op/sense/Avatar';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { cn } from '@op/sense/lib/utils';
import { useState } from 'react';
import { LuBell } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { NotificationRowContent, RowActionsTarget } from './notificationRows';

export type NotificationRowVariant = 'compact' | 'wide';

export const NotificationItems = ({
  items,
  variant,
  onNavigate,
  className,
}: {
  items: NotificationEncoded[];
  variant: NotificationRowVariant;
  onNavigate?: () => void;
  className?: string;
}) => {
  const markRead = trpc.notifications.markRead.useMutation();

  return (
    <ul
      className={cn(
        'flex flex-col',
        variant === 'wide' && '@container',
        className,
      )}
    >
      {items.map((notification) => (
        <NotificationRow
          key={notification.id}
          notification={notification}
          variant={variant}
          onOpen={() => {
            if (!notification.readAt) {
              markRead.mutate({
                ids: notification.group?.ids ?? [notification.id],
              });
            }
            onNavigate?.();
          }}
        />
      ))}
    </ul>
  );
};

export const NotificationRow = ({
  notification,
  variant,
  onOpen,
}: {
  notification: NotificationEncoded;
  variant: NotificationRowVariant;
  onOpen: () => void;
}) => {
  const isWide = variant === 'wide';
  const timestamp = notification.createdAt ?? notification.activity.createdAt;
  const relativeTime = useRelativeTime(timestamp ?? new Date(), {
    style: isWide ? 'long' : 'narrow',
  });
  const t = useTranslations('notifications');
  const [actionsTarget, setActionsTarget] = useState<HTMLElement | null>(null);
  const content = (
    <>
      <span
        aria-hidden
        className={
          notification.readAt
            ? 'invisible size-2 flex-none self-center rounded-full'
            : 'size-2 flex-none self-center rounded-full bg-primary'
        }
      />
      <NotificationMedia
        actor={notification.actor}
        subjectImage={notification.subjectImage}
        faces={notification.group?.faces ?? []}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {!notification.readAt && (
          <span className="sr-only">{t('unreadRowLabel')}</span>
        )}
        <RowActionsTarget.Provider value={actionsTarget}>
          <NotificationRowContent notification={notification} />
        </RowActionsTarget.Provider>
      </div>
      <span
        className={cn(
          'flex-none text-label text-muted-foreground',
          isWide
            ? 'w-24 self-center text-end @max-lg:ms-16 @max-lg:-mt-2 @max-lg:w-auto @max-lg:basis-full @max-lg:text-start'
            : 'self-start',
        )}
      >
        {relativeTime}
      </span>
      {isWide && (
        <div
          ref={setActionsTarget}
          className="flex w-44 flex-none items-center justify-end gap-2 self-center @max-2xl:ms-16 @max-2xl:w-auto @max-2xl:basis-full @max-2xl:justify-start @max-2xl:empty:hidden"
        />
      )}
    </>
  );
  const layout = cn('flex gap-3 px-4', isWide ? 'flex-wrap py-4' : 'py-3');

  if (!notification.href) {
    return (
      <li
        className={cn(
          layout,
          'border-b border-border transition-colors duration-600 last:border-b-0 has-data-[fresh=true]:bg-accent motion-reduce:transition-none',
        )}
      >
        {content}
      </li>
    );
  }

  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={notification.href}
        onClick={onOpen}
        className={cn(layout, 'hover:bg-muted focus-visible:bg-muted')}
      >
        {content}
      </Link>
    </li>
  );
};

// The row text already names the actor or the subject, so the media stays
// decorative.
const NotificationMedia = ({
  actor,
  subjectImage,
  faces,
}: {
  actor: NotificationEncoded['actor'];
  subjectImage: NotificationEncoded['subjectImage'];
  faces: NonNullable<NotificationEncoded['group']>['faces'];
}) => {
  const [newest, next] = faces;
  if (newest && next) {
    // Two faces overlap on the diagonal inside the single avatar's slot.
    return (
      <span aria-hidden className="relative size-8 flex-none self-center">
        {[newest, next].map((face, index) => (
          <ProfileAvatar
            key={face.id}
            name={face.name}
            {...getAvatarImageProps(getPublicUrl(face.avatarImage?.name))}
            alt=""
            className={cn(
              'absolute size-5.5 ring-2 ring-background',
              index === 0 ? 'start-0 top-0 z-10' : 'end-0 bottom-0',
            )}
          />
        ))}
      </span>
    );
  }

  if (!actor && subjectImage) {
    const shape = subjectImage.kind === 'cover' ? 'rounded-sm' : 'rounded-full';

    return (
      <Avatar aria-hidden className={cn('flex-none self-center', shape)}>
        <AvatarImage
          {...getAvatarImageProps(getPublicUrl(subjectImage.image.name))}
          alt=""
          className={shape}
        />
        <AvatarFallback className={shape} />
      </Avatar>
    );
  }

  if (!actor) {
    return (
      <span
        aria-hidden
        className="flex size-8 flex-none items-center justify-center self-center rounded-md border border-border"
      >
        <LuBell className="size-4 text-muted-foreground" />
      </span>
    );
  }

  return (
    <ProfileAvatar
      name={actor.name}
      {...getAvatarImageProps(getPublicUrl(actor.avatarImage?.name))}
      alt=""
      className="flex-none self-center"
    />
  );
};
