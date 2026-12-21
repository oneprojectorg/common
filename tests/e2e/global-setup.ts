import { seedSharedCollaborationDocuments } from '@op/common/testing/data';

/** Seeds the collaborative documents that specs name by a fixed id. */
export default async function globalSetup() {
  await seedSharedCollaborationDocuments();
}
