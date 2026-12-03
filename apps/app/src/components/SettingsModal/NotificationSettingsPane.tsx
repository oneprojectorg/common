'use client';

import { trpc } from '@op/api/client';
import { Skeleton } from '@op/sense/Skeleton';
import { Suspense, useEffect } from 'react';

import { useTranslations } from '@/lib/i18n';

import ErrorBoundary from '../ErrorBoundary';
import {
  type NotificationChannels,
  NotificationSettings,
  type NotificationTopic,
} from './NotificationSettings';
import { createSaveQueue } from './saveQueue';

// The modal's topics keep the names its copy uses; the server categories are
// the stored vocabulary. This map is the one place the two meet.
const CATEGORY_BY_TOPIC = {
  replies: 'proposalsAndComments',
  follows: 'thingsYouFollow',
  processUpdates: 'processUpdates',
  relationshipRequests: 'relationshipRequests',
} as const;

type NotificationCategory = (typeof CATEGORY_BY_TOPIC)[NotificationTopic];
type ChannelPatch = Partial<NotificationChannels>;
type PreferencesPatch = Partial<Record<NotificationCategory, ChannelPatch>>;
type ServerPreferences = Record<NotificationCategory, NotificationChannels>;

interface NotificationSettingsPaneProps {
  email: string | null;
  phone: string | null;
  onGoToAccount: () => void;
}

// The queue outlives the pane: Settings can close and reopen while saves are
// in flight, and a second queue racing the first could land a stale patch
// last. The pane binds these to its mutation on every render.
let runSave: (patch: PreferencesPatch) => Promise<unknown> = () =>
  Promise.resolve();
let onSavesSettled: () => void = () => {};
const saveNotificationPatch = createSaveQueue<PreferencesPatch>({
  run: (patch) => runSave(patch),
  merge: (pending, next) => mergePatches(pending, next),
  onIdle: () => onSavesSettled(),
});

// What the queue has not finished saving. A remount's fresh fetch does not
// include it yet, so the pane lays it over the fetched preferences.
let unsavedPatch: PreferencesPatch = {};

export const NotificationSettingsPane = (
  props: NotificationSettingsPaneProps,
) => (
  <ErrorBoundary>
    <Suspense fallback={<NotificationSettingsSkeleton />}>
      <SavedNotificationSettings {...props} />
    </Suspense>
  </ErrorBoundary>
);

const SavedNotificationSettings = ({
  email,
  phone,
  onGoToAccount,
}: NotificationSettingsPaneProps) => {
  const t = useTranslations('settings');
  const utils = trpc.useUtils();
  const [preferences] =
    trpc.account.getNotificationPreferences.useSuspenseQuery(undefined, {
      refetchOnMount: 'always',
    });

  const update = trpc.account.updateNotificationPreferences.useMutation({
    onMutate: () => utils.account.getNotificationPreferences.cancel(),
  });
  useEffect(() => {
    runSave = (patch) => update.mutateAsync(patch);
    onSavesSettled = () => {
      unsavedPatch = {};
      void utils.account.getNotificationPreferences.invalidate();
    };
  });

  const setNotification = async (
    topic: NotificationTopic,
    channel: keyof NotificationChannels,
    enabled: boolean,
  ) => {
    const patch: PreferencesPatch = {
      [CATEGORY_BY_TOPIC[topic]]: { [channel]: enabled },
    };
    unsavedPatch = mergePatches(unsavedPatch, patch);
    await utils.account.getNotificationPreferences.cancel();
    utils.account.getNotificationPreferences.setData(undefined, (prev) =>
      prev ? applyPatch(prev, patch) : prev,
    );
    saveNotificationPatch(patch);
  };

  let status: string | null = null;
  if (update.isPending) {
    status = t('savingStatus');
  } else if (update.isError) {
    status = t('saveErrorStatus');
  } else if (update.isSuccess) {
    status = t('savedStatus');
  }

  return (
    <div className="flex flex-col gap-4">
      <NotificationSettings
        email={email}
        phone={phone}
        notifications={toTopicPreferences(
          applyPatch(preferences, unsavedPatch),
        )}
        setNotification={(topic, channel, enabled) => {
          void setNotification(topic, channel, enabled);
        }}
        onGoToAccount={onGoToAccount}
      />
      <p aria-live="polite" className="text-label text-muted-foreground">
        {status}
      </p>
    </div>
  );
};

const toTopicPreferences = (preferences: ServerPreferences) => ({
  replies: preferences.proposalsAndComments,
  follows: preferences.thingsYouFollow,
  processUpdates: preferences.processUpdates,
  relationshipRequests: preferences.relationshipRequests,
});

const applyPatch = (
  prev: ServerPreferences,
  patch: PreferencesPatch,
): ServerPreferences => ({
  proposalsAndComments: {
    ...prev.proposalsAndComments,
    ...patch.proposalsAndComments,
  },
  thingsYouFollow: { ...prev.thingsYouFollow, ...patch.thingsYouFollow },
  processUpdates: { ...prev.processUpdates, ...patch.processUpdates },
  relationshipRequests: {
    ...prev.relationshipRequests,
    ...patch.relationshipRequests,
  },
});

const mergePatches = (
  pending: PreferencesPatch,
  next: PreferencesPatch,
): PreferencesPatch => ({
  proposalsAndComments: {
    ...pending.proposalsAndComments,
    ...next.proposalsAndComments,
  },
  thingsYouFollow: { ...pending.thingsYouFollow, ...next.thingsYouFollow },
  processUpdates: { ...pending.processUpdates, ...next.processUpdates },
  relationshipRequests: {
    ...pending.relationshipRequests,
    ...next.relationshipRequests,
  },
});

const NotificationSettingsSkeleton = () => (
  <div className="flex flex-col gap-8">
    {Object.keys(CATEGORY_BY_TOPIC).map((topic) => (
      <div key={topic} className="flex flex-col gap-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-72" />
        <Skeleton className="h-6 w-40" />
      </div>
    ))}
  </div>
);
