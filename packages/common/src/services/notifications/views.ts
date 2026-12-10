import { z } from 'zod';

// This module is client-safe: the API encoder and the app import it through
// @op/common/client, so it must not import the database or the event client.

export const PROPOSAL_COMMENT_POSTED = 'proposalComment/posted';

export const getProposalPath = ({
  decisionSlug,
  proposalProfileId,
}: {
  decisionSlug: string;
  proposalProfileId: string;
}): string => `/decisions/${decisionSlug}/proposal/${proposalProfileId}`;

export const proposalCommentSnapshotSchema = z.object({
  commenterName: z.string(),
  proposalTitle: z.string(),
  processName: z.string(),
  decisionSlug: z.string().nullable(),
  proposalProfileId: z.string(),
  commentExcerpt: z.string(),
});

export type ProposalCommentSnapshot = z.infer<
  typeof proposalCommentSnapshotSchema
>;

export interface NotificationView {
  read: (
    snapshot: unknown,
  ) => { snapshot: unknown; href: string | null } | null;
}

const defineView = <TSnapshot>(
  schema: z.ZodType<TSnapshot>,
  buildHref: (snapshot: TSnapshot) => string | null,
): NotificationView => ({
  read: (raw) => {
    const parsed = schema.safeParse(raw);
    return parsed.success
      ? { snapshot: parsed.data, href: buildHref(parsed.data) }
      : null;
  },
});

const notificationViews: Record<string, NotificationView> = {
  [PROPOSAL_COMMENT_POSTED]: defineView(
    proposalCommentSnapshotSchema,
    ({ decisionSlug, proposalProfileId }) =>
      decisionSlug
        ? getProposalPath({ decisionSlug, proposalProfileId })
        : null,
  ),
};

export const getNotificationView = (verb: string): NotificationView | null =>
  Object.hasOwn(notificationViews, verb)
    ? (notificationViews[verb] ?? null)
    : null;
