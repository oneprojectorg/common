import {
  COMMENT_POSTED,
  PROJECT_ARCHIVED,
  PROJECT_STEWARD_ACCEPTED,
  PROJECT_STEWARD_ASKED,
  PROJECT_STEWARD_DECLINED,
  PROJECT_UPDATE_DUE,
  PROJECT_UPDATE_POSTED,
  PROPOSAL_COMMENT_POSTED,
  postCommentSnapshotSchema,
  projectArchivedSnapshotSchema,
  projectStewardAnswerSnapshotSchema,
  projectStewardAskedSnapshotSchema,
  projectUpdateDueSnapshotSchema,
  projectUpdateSnapshotSchema,
  proposalCommentSnapshotSchema,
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
    verb: z.literal(PROJECT_UPDATE_POSTED),
    snapshot: projectUpdateSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROJECT_STEWARD_ASKED),
    snapshot: projectStewardAskedSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROJECT_STEWARD_ACCEPTED),
    snapshot: projectStewardAnswerSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROJECT_STEWARD_DECLINED),
    snapshot: projectStewardAnswerSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROJECT_ARCHIVED),
    snapshot: projectArchivedSnapshotSchema,
  }),
  z.object({
    ...notificationBase,
    verb: z.literal(PROJECT_UPDATE_DUE),
    snapshot: projectUpdateDueSnapshotSchema,
  }),
]);

export type NotificationEncoded = z.infer<typeof notificationEncoder>;
