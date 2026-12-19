import { PROJECT_STATUSES, list } from '@op/common/client';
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

export const projectWithAccessEncoder = projectEncoder.extend({
  access: projectAccessEncoder,
  /** The status before the current one. Null when it had none. */
  previousStatus: z.enum(PROJECT_STATUSES).nullable(),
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

/** The status of each update in a page of the project's feed. */
export const projectUpdateStatusesEncoder = list(
  z.object({
    postId: z.uuid(),
    /** The status the update moved the project to, or had when it was posted. */
    status: z.enum(PROJECT_STATUSES),
    isStatusChange: z.boolean(),
  }),
);
