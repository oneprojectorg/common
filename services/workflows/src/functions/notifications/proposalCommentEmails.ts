import type { NotificationDeliveryRecord } from '@op/common';

export interface PendingEmail {
  authUserId: string;
  email: string;
  notificationIds: string[];
}

export const groupNotificationsByRecipient = (
  undelivered: ReadonlyArray<{ id: string; authUserId: string }>,
  recipients: ReadonlyArray<{ authUserId: string; email: string | null }>,
): PendingEmail[] => {
  const emailByUserId = new Map(
    recipients.map(({ authUserId, email }) => [authUserId, email]),
  );
  const pending = new Map<string, PendingEmail>();

  for (const { id, authUserId } of undelivered) {
    const email = emailByUserId.get(authUserId);
    if (!email) {
      continue;
    }
    const entry = pending.get(authUserId);
    if (entry) {
      entry.notificationIds.push(id);
    } else {
      pending.set(authUserId, { authUserId, email, notificationIds: [id] });
    }
  }

  return [...pending.values()];
};

export const toDeliveryRecords = (
  pending: ReadonlyArray<PendingEmail>,
  providerMessages: ReadonlyArray<{ id: string }>,
): NotificationDeliveryRecord[] =>
  pending.flatMap(({ notificationIds }, index) =>
    notificationIds.map((notificationId) => ({
      notificationId,
      channel: 'email',
      providerMessageId: providerMessages[index]?.id ?? null,
      status: 'sent',
    })),
  );
