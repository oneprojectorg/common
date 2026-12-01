import { allowList } from '@op/db/schema';
import { db } from '@op/db/test';

import { NETWORK_TEST_EMAIL_DOMAIN } from './constants';

/**
 * Adds an allow-list entry for a fixture email on the network test domain, so
 * the user is a network member. A user on any other domain stays outside the
 * network. Global teardown deletes these entries.
 */
export async function allowListNetworkTestEmail(email: string) {
  const normalizedEmail = email.toLowerCase();

  if (normalizedEmail.split('@')[1] !== NETWORK_TEST_EMAIL_DOMAIN) {
    return;
  }

  await db.insert(allowList).values({ email: normalizedEmail });
}
