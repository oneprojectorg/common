import {
  PROJECT_HISTORY_EVENT_TYPES,
  PROJECT_STATUSES,
  list,
  paginated,
} from '@op/common/client';
import { z } from 'zod';

import { baseProfileEncoder } from './baseProfile';
import { storageItemEncoder } from './storageItem';

const projectLocationEncoder = z.object({
  placeId: z.string(),
  address: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
});

const projectStewardEncoder = baseProfileEncoder
  .pick({
    id: true,
    name: true,
    slug: true,
    type: true,
    bio: true,
    avatarImage: true,
  })
  .extend({
    /** When the organization accepted. Null while the ask is pending. */
    acceptedAt: z.string().nullable(),
  });

export const projectEncoder = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  processInstanceId: z.uuid().nullable(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  website: z.string().nullable(),
  headerImage: storageItemEncoder.nullable(),
  location: projectLocationEncoder.nullable(),
  stewards: z.array(projectStewardEncoder),
  status: z.enum(PROJECT_STATUSES),
  /** When the status was set. Null while the project has the default status. */
  statusUpdatedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export type Project = z.infer<typeof projectEncoder>;

/** A project on the Projects list. */
export const listedProjectEncoder = projectEncoder.extend({
  /** When the newest update was posted. Null when the project has none. */
  lastUpdatedAt: z.string().nullable(),
});

export type ListedProject = z.infer<typeof listedProjectEncoder>;

/** The project's steward links after a change to them, accepted first. */
export const projectStewardsEncoder = projectEncoder.pick({
  id: true,
  stewards: true,
});

/** What the caller may do on the project. For the UI only, not a gate. */
const projectAccessEncoder = z.object({
  update: z.boolean(),
  delete: z.boolean(),
  admin: z.boolean(),
});

/** The profile that made a status change. */
const projectStatusActorEncoder = baseProfileEncoder.pick({
  id: true,
  name: true,
  slug: true,
  type: true,
});

/** Why and when the project was archived. */
const projectArchiveEncoder = z.object({
  archivedAt: z.string(),
  /** Null when the profile was deleted. */
  archivedBy: projectStatusActorEncoder.nullable(),
  /** The reason update's text. Null when the update was deleted. */
  note: z.string().nullable(),
});

export const projectWithAccessEncoder = projectEncoder.extend({
  access: projectAccessEncoder,
  /** The latest status that is not `archived`, which the phase track shows. */
  phase: z.enum(PROJECT_STATUSES),
  /** When the phase was set. Null while the project has the default status. */
  phaseUpdatedAt: z.string().nullable(),
  /** The phase before the current one. Null when it had none. */
  previousPhase: z.enum(PROJECT_STATUSES).nullable(),
  /** Null while the project is not archived. */
  archive: projectArchiveEncoder.nullable(),
  /** The pending stewardships the caller may accept or decline. */
  answerableStewardProfileIds: z.array(z.uuid()),
});

export type ProjectWithAccess = z.infer<typeof projectWithAccessEncoder>;

export const deletedProjectEncoder = z.object({
  id: z.uuid(),
});

/** The project's status after `setStatus`. */
export const projectStatusEncoder = projectEncoder.pick({
  id: true,
  status: true,
  statusUpdatedAt: true,
});

/**
 * One page of the project's timeline, newest first: the status of each update,
 * and the archive and restore changes that have no update.
 */
export const projectUpdateStatusesEncoder = list(
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('post'),
      postId: z.uuid(),
      /** The status the update moved the project to, or had when it was posted. */
      status: z.enum(PROJECT_STATUSES),
      isStatusChange: z.boolean(),
    }),
    z.object({
      type: z.enum(['archived', 'restored']),
      id: z.uuid(),
      createdAt: z.string(),
      /** Null when the profile was deleted. */
      createdByProfile: projectStatusActorEncoder.nullable(),
    }),
  ]),
);

export type ProjectTimelineItem = z.infer<
  typeof projectUpdateStatusesEncoder
>['items'][number];

/** One page of a project's history, newest first. */
export const projectHistoryEncoder = paginated(
  z.object({
    id: z.string(),
    type: z.enum(PROJECT_HISTORY_EVENT_TYPES),
    occurredAt: z.string(),
    /** Who created the project or set the status, or the steward organization. Null when unknown. */
    profile: baseProfileEncoder
      .pick({ id: true, name: true, slug: true, type: true, avatarImage: true })
      .nullable(),
    /** The status a `status_changed` event moved the project to. */
    status: z.enum(PROJECT_STATUSES).nullable(),
    /** The reason of an `archived` event. Null when its update is gone or hidden. */
    note: z.string().nullable(),
  }),
);

export type ProjectHistoryEvent = z.infer<
  typeof projectHistoryEncoder
>['items'][number];
