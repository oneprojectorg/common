import { getPseudonymNumbers, pseudonymKey } from '../posts/postPseudonyms';
import { pseudonymousProfileId } from './pseudonymousProfileId';

export async function getReviewerPseudonyms(
  scopeProfileId: string | null,
  profileIds: string[],
): Promise<Map<string, number>> {
  if (!scopeProfileId) {
    return new Map();
  }
  const numbers = await getPseudonymNumbers([scopeProfileId], profileIds);
  const byProfileId = new Map<string, number>();
  for (const profileId of profileIds) {
    const participantNumber = numbers.get(
      pseudonymKey(scopeProfileId, profileId),
    );
    if (participantNumber !== undefined) {
      byProfileId.set(profileId, participantNumber);
    }
  }
  return byProfileId;
}

export const shownReviewerProfileId = (
  scopeProfileId: string,
  profileId: string,
  participantNumber: number | undefined,
) =>
  participantNumber === undefined
    ? profileId
    : pseudonymousProfileId(scopeProfileId, participantNumber);
