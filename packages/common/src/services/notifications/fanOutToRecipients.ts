import { fanOutNotifications } from './fanOutNotifications';
import type { VerbRecipient } from './verbs/types';

export const fanOutToRecipients = async ({
  activityId,
  recipients,
}: {
  activityId: string;
  recipients: ReadonlyArray<VerbRecipient>;
}): Promise<{ inserted: number }> => {
  const groups = new Map<string, Array<VerbRecipient>>();
  for (const recipient of recipients) {
    const key = `${recipient.category}:${recipient.actionRequired}`;
    const group = groups.get(key);
    if (group) {
      group.push(recipient);
    } else {
      groups.set(key, [recipient]);
    }
  }

  let inserted = 0;
  for (const group of groups.values()) {
    const [first] = group;
    if (!first) {
      continue;
    }
    const result = await fanOutNotifications({
      activityId,
      authUserIds: group.map(({ authUserId }) => authUserId),
      category: first.category,
      actionRequired: first.actionRequired,
    });
    inserted += result.inserted;
  }

  return { inserted };
};
