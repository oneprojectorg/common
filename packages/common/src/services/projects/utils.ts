import { PROJECT_FALLBACK_PLACE_ID_PREFIX } from '../profile/locationPlaceIds';

/** The `placeId` of a project location that the geocoder found no place for. */
export const projectFallbackPlaceId = (profileId: string) =>
  `${PROJECT_FALLBACK_PLACE_ID_PREFIX}${profileId}`;

const STATUS_REASON_MAX_LENGTH = 110;

/**
 * The first sentence of an update, for the reason line under a project's
 * status: up to the first `.`, `!` or `?`, cut on a word to 110 characters
 * with an ellipsis. Null for empty text.
 */
export const getFirstSentence = (text: string): string | null => {
  const trimmed = text.trim();
  const endIndex = trimmed.search(/[.!?]/);
  const sentence = (
    endIndex === -1 ? trimmed : trimmed.slice(0, endIndex + 1)
  ).trim();

  if (sentence.length <= STATUS_REASON_MAX_LENGTH) {
    return sentence || null;
  }

  const cut = sentence.slice(0, STATUS_REASON_MAX_LENGTH - 3);
  const lastSpaceIndex = getLastWhitespaceIndex(cut);
  const wordCut = lastSpaceIndex === -1 ? cut : cut.slice(0, lastSpaceIndex);

  return `${wordCut.trimEnd()}…`;
};

const getLastWhitespaceIndex = (text: string): number => {
  for (let index = text.length - 1; index >= 0; index--) {
    if (/\s/.test(text.charAt(index))) {
      return index;
    }
  }

  return -1;
};
