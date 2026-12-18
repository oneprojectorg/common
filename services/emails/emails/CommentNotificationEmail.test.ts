import { describe, expect, it } from 'vitest';

import { CommentNotificationEmail } from './CommentNotificationEmail';

describe('CommentNotificationEmail.commenterLabel', () => {
  it('names an anonymous commenter by their participant number', () => {
    const label = CommentNotificationEmail.commenterLabel({
      name: '',
      participantNumber: 4821,
    });

    expect(label).toBe('Participant 4821');
    expect(CommentNotificationEmail.subject(label, 'proposal')).toBe(
      'Participant 4821 commented on your proposal',
    );
  });

  it('keeps the name of a commenter who shows it', () => {
    expect(
      CommentNotificationEmail.commenterLabel({
        name: 'Ada Lovelace',
        participantNumber: null,
      }),
    ).toBe('Ada Lovelace');
  });

  it('keeps the name when an older context has no participant number', () => {
    expect(
      CommentNotificationEmail.commenterLabel({
        name: 'Ada Lovelace',
        participantNumber: undefined,
      }),
    ).toBe('Ada Lovelace');
  });
});
