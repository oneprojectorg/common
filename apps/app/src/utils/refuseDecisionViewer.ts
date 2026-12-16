import { forbidden } from 'next/navigation';

import { getUser } from './getUser';
import { assertRealAccount } from './walledGarden';

// Link mode, because an anonymous viewer may already own a submitted proposal.
export async function refuseDecisionViewer(): Promise<never> {
  await assertRealAccount({ user: await getUser(), linkAnonymous: true });
  forbidden();
}
