import {
  COMMENT_POSTED,
  PROPOSAL_COMMENT_POSTED,
  REACTION_ADDED,
  REVISION_REQUESTED,
  postCommentSnapshotSchema,
  postReactionSnapshotSchema,
  proposalCommentSnapshotSchema,
  revisionRequestSnapshotSchema,
} from '@op/common/client';
import { notificationCategories } from '@op/db/schema';
import { z } from 'zod';

export const notificationActivityEncoder = z.object({
  id: z.string(),
  actorId: z.string().nullable(),
  objectType: z.string().nullable(),
  objectId: z.string().nullable(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  createdAt: z.string().nullable(),
});

const notificationBase = {
  id: z.string(),
  category: z.enum(notificationCategories),
  actionRequired: z.boolean(),
  seenAt: z.string().nullable(),
  readAt: z.string().nullable(),
  resolvedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  href: z.string().nullable(),
  activity: notificationActivityEncoder,
};

export const notificationEncoder = z.discriminatedUnion('verb', [
  z.object({
    ...notificationBase,
    verb: z.literal(PROPOSAL_COMMENT_POSTED),
    snapshot: proposalCommentSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(COMMENT_POSTED),
    snapshot: postCommentSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REACTION_ADDED),
    snapshot: postReactionSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(REVISION_REQUESTED),
    snapshot: revisionRequestSnapshotSchema,
  }),
]);

export type NotificationEncoded = z.infer<typeof notificationEncoder>;
