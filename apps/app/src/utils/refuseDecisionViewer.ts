import { forbidden } from 'next/navigation';

import { getUser } from './getUser';
import { assertRealAccount } from './walledGarden';

/**
 * `forbidden()` for a decision route, except that a signed-out or anonymous
 * viewer goes to login first: signing in may grant access, and an anonymous
 * viewer may already own a submitted proposal, so they get link mode.
 */
export async function refuseDecisionViewer(): Promise<never> {
  await assertRealAccount({ user: await getUser(), linkAnonymous: true });
  forbidden();
}
