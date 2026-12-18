import type { DbClient } from '@op/db/client';

import { PROPOSAL_FALLBACK_PLACE_ID_PREFIX } from '../profile/locationPlaceIds';
import { syncProfileLocation } from '../profile/syncProfileLocation';
import { normalizeLocation } from './proposalDataSchema';

/**
 * Projects `proposalData.location` onto the proposal's profile with
 * `syncProfileLocation`, rather than a bespoke column on
 * `decision_proposals`. Each proposal's exact pin stays in proposalData.
 *
 * Never throws on a bad value — a malformed location degrades to "no link"
 * instead of failing the surrounding write. Must run inside the same
 * transaction as the proposal write (`tx`).
 */
export async function syncProposalProfileLocation(
  tx: DbClient,
  proposalProfileId: string,
  proposalData: Record<string, unknown> | null | undefined,
): Promise<void> {
  await syncProfileLocation({
    tx,
    profileId: proposalProfileId,
    location: normalizeLocation(proposalData?.location),
    fallbackPlaceId: `${PROPOSAL_FALLBACK_PLACE_ID_PREFIX}${proposalProfileId}`,
  });
}
