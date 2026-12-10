import { describe, expect, it } from 'vitest';

import {
  groupNotificationsByRecipient,
  toDeliveryRecords,
} from './proposalCommentEmails';

describe('groupNotificationsByRecipient', () => {
  it('gives each recipient with an address one email for all their notifications', () => {
    const undelivered = [
      { id: 'n-1', authUserId: 'u-1' },
      { id: 'n-2', authUserId: 'u-2' },
      { id: 'n-3', authUserId: 'u-1' },
      { id: 'n-4', authUserId: 'u-3' },
    ];
    const recipients = [
      { authUserId: 'u-1', email: 'one@example.org' },
      { authUserId: 'u-2', email: null },
    ];

    expect(groupNotificationsByRecipient(undelivered, recipients)).toEqual([
      {
        authUserId: 'u-1',
        email: 'one@example.org',
        notificationIds: ['n-1', 'n-3'],
      },
    ]);
  });
});

describe('toDeliveryRecords', () => {
  it('records each covered notification with its email provider id, or null when absent', () => {
    const pending = [
      {
        authUserId: 'u-1',
        email: 'one@example.org',
        notificationIds: ['n-1', 'n-2'],
      },
      { authUserId: 'u-2', email: 'two@example.org', notificationIds: ['n-3'] },
    ];

    expect(toDeliveryRecords(pending, [{ id: 'msg-1' }])).toEqual([
      {
        notificationId: 'n-1',
        channel: 'email',
        providerMessageId: 'msg-1',
        status: 'sent',
      },
      {
        notificationId: 'n-2',
        channel: 'email',
        providerMessageId: 'msg-1',
        status: 'sent',
      },
      {
        notificationId: 'n-3',
        channel: 'email',
        providerMessageId: null,
        status: 'sent',
      },
    ]);
  });
});
