import type { ProjectWithAccess } from '@op/api/encoders';

/** A project from scratch that the viewer can update and delete. */
export const editableProject: ProjectWithAccess = {
  id: '00000000-0000-4000-8000-000000000001',
  profileId: '00000000-0000-4000-8000-000000000002',
  processInstanceId: null,
  name: 'Community garden',
  slug: 'community-garden',
  description: 'What gets done',
  website: 'https://example.org/',
  headerImage: null,
  location: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  access: { admin: true, update: true, delete: true },
};
