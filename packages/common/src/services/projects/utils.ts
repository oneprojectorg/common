import type { Cadence } from '@op/types/cadence';

import { getNextCadenceDate } from '../cadence';
import { PROJECT_FALLBACK_PLACE_ID_PREFIX } from '../profile/locationPlaceIds';
import {
  ARCHIVED_PROJECT_STATUS,
  PROJECT_STATUS_KINDS_WITHOUT_UPDATES,
  type ProjectStatusKind,
  type ProjectUpdateCadenceInput,
  RESERVED_PROJECT_STATUSES,
} from './schemas';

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

type ProjectStatusRow = {
  status: string;
  createdAt: string;
  postId: string | null;
  /** The text of the update that set the status. Null when it had none or it is gone. */
  postContent: string | null;
};

type ProjectStatusHistory = {
  /** The latest phase. Null when the project has no phase row. */
  phase: string | null;
  phaseSetAt: string | null;
  /** The phase before the latest one. */
  previousPhase: string | null;
  /** When the project last reached each phase, by phase id. */
  phaseReachedDates: Record<string, string>;
  /** The first sentence of the update that set the latest status. */
  statusReason: string | null;
};

/**
 * Reads a project's status rows, oldest first. A restore puts back the status
 * the project had, so a restored archive and its restore drop out: the status
 * keeps the date and the reason it had before the archive. A restore is the
 * row with no update right after an archive, as in the project's history.
 */
export const resolveProjectStatusHistory = (
  rows: ProjectStatusRow[],
): ProjectStatusHistory => {
  const keptRows = rows.filter((row, index) => {
    const isRestoredArchive =
      row.status === ARCHIVED_PROJECT_STATUS && index < rows.length - 1;
    const isRestore =
      rows[index - 1]?.status === ARCHIVED_PROJECT_STATUS &&
      row.postId === null;

    return !isRestoredArchive && !isRestore;
  });
  const phaseRows = keptRows.filter(
    ({ status }) => !RESERVED_PROJECT_STATUSES.includes(status),
  );
  const latestPhaseRow = phaseRows.at(-1);
  const latestRow = keptRows.at(-1);

  return {
    phase: latestPhaseRow?.status ?? null,
    phaseSetAt: latestPhaseRow?.createdAt ?? null,
    previousPhase: phaseRows.at(-2)?.status ?? null,
    phaseReachedDates: Object.fromEntries(
      phaseRows.map(({ status, createdAt }) => [status, createdAt]),
    ),
    statusReason: latestRow?.postContent
      ? getFirstSentence(latestRow.postContent)
      : null,
  };
};

const getLastWhitespaceIndex = (text: string): number => {
  for (let index = text.length - 1; index >= 0; index--) {
    if (/\s/.test(text.charAt(index))) {
      return index;
    }
  }

  return -1;
};

/** The UTC day of `date`, as `YYYY-MM-DD`. */
export const getUtcDay = (date: Date): string =>
  date.toISOString().slice(0, 10);

/**
 * The next update the cadence asks for: one cadence after the last update,
 * or one cadence after `today` when that date is already past.
 */
export const resolveProjectUpdateDueOn = ({
  cadence,
  lastUpdatedOn,
  today,
}: {
  cadence: Cadence;
  lastUpdatedOn: string;
  today: string;
}): string | null => {
  const dueOn = getNextCadenceDate({ cadence, after: lastUpdatedOn });

  if (dueOn !== null && dueOn < today) {
    return getNextCadenceDate({ cadence, after: today });
  }

  return dueOn;
};

/** Whether a project with a status of this kind still owes updates. */
export const isProjectOwingUpdates = (kind: ProjectStatusKind): boolean =>
  !PROJECT_STATUS_KINDS_WITHOUT_UPDATES.includes(kind);

/** The cadence to store: a list of dates keeps each date once, in order. */
export const toStoredUpdateCadence = (
  updateCadence: ProjectUpdateCadenceInput,
): Cadence | null => {
  if (updateCadence?.kind !== 'dates') {
    return updateCadence;
  }

  return { kind: 'dates', dates: [...new Set(updateCadence.dates)].sort() };
};
