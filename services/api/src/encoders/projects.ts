import { z } from 'zod';

import { storageItemEncoder } from './storageItem';

const projectLocationEncoder = z.object({
  placeId: z.string(),
  address: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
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
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

export type Project = z.infer<typeof projectEncoder>;

/** What the caller may do on the project. For the UI only, not a gate. */
const projectAccessEncoder = z.object({
  admin: z.boolean(),
  update: z.boolean(),
  delete: z.boolean(),
});

export const projectWithAccessEncoder = projectEncoder.extend({
  access: projectAccessEncoder,
});

export type ProjectWithAccess = z.infer<typeof projectWithAccessEncoder>;

export const deletedProjectEncoder = z.object({
  id: z.uuid(),
});
