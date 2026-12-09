import type { NotificationDeliveryRecord } from '@op/common';

type Sendable<N> = { notification: N; email: string };

export const pairNotificationsWithEmails = <N extends { authUserId: string }>(
  undelivered: ReadonlyArray<N>,
  recipients: ReadonlyArray<{ authUserId: string; email: string | null }>,
): Array<Sendable<N>> => {
  const emailByUserId = new Map(
    recipients.map(({ authUserId, email }) => [authUserId, email]),
  );

  return undelivered.flatMap((notification) => {
    const email = emailByUserId.get(notification.authUserId);
    return email ? [{ notification, email }] : [];
  });
};

export const toDeliveryRecords = (
  sendable: ReadonlyArray<Sendable<{ id: string }>>,
  providerMessages: ReadonlyArray<{ id: string }>,
): NotificationDeliveryRecord[] =>
  sendable.map(({ notification }, index) => ({
    notificationId: notification.id,
    channel: 'email',
    providerMessageId: providerMessages[index]?.id ?? null,
    status: 'sent',
  }));
