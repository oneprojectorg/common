import { describe, expect, it } from 'vitest';

import {
  pairNotificationsWithEmails,
  toDeliveryRecords,
} from './proposalCommentEmails';

describe('pairNotificationsWithEmails', () => {
  it('pairs each undelivered notification with its recipient address', () => {
    const undelivered = [
      { id: 'n-1', authUserId: 'u-1' },
      { id: 'n-2', authUserId: 'u-2' },
      { id: 'n-3', authUserId: 'u-3' },
    ];
    const recipients = [
      { authUserId: 'u-1', email: 'one@example.org' },
      { authUserId: 'u-2', email: null },
    ];

    expect(pairNotificationsWithEmails(undelivered, recipients)).toEqual([
      { notification: undelivered[0], email: 'one@example.org' },
    ]);
  });
});

describe('toDeliveryRecords', () => {
  it('records the provider id at the same position, or null when absent', () => {
    const sendable = [
      { notification: { id: 'n-1' }, email: 'one@example.org' },
      { notification: { id: 'n-2' }, email: 'two@example.org' },
    ];

    expect(toDeliveryRecords(sendable, [{ id: 'msg-1' }])).toEqual([
      {
        notificationId: 'n-1',
        channel: 'email',
        providerMessageId: 'msg-1',
        status: 'sent',
      },
      {
        notificationId: 'n-2',
        channel: 'email',
        providerMessageId: null,
        status: 'sent',
      },
    ]);
  });
});
