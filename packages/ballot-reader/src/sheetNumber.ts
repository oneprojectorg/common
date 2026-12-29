import type { ExternalBallotReading } from '@op/types/externalBallotScan';
import {
  type BallotSheetDirection,
  getBallotSheetNumberDigitBoxes,
} from '@op/types/externalBallotSheet';

import {
  expandBox,
  type Orientation,
  type SheetCorners,
  unionBox,
} from './geometry';
import { MICR_TEMPLATES } from './micrTemplates';
import type { CV, Mat, MatScope } from './openCv';
import { warpRegion } from './rectify';

type SheetNumberReading = ExternalBallotReading['sheetNumber'];

/** How far the number may stand from its box after the warp, in page pixels. */
const SEARCH_MARGIN = 3;
/** How far one digit may stand from the others' offset, in page pixels. */
const DIGIT_SLACK = 1;
/**
 * Both the cells and the templates are softened by this much, in page
 * pixels, so a soft capture differs less from the sharp templates.
 */
const BLUR = 0.25;
/** A digit whose best match scores below this is not read. */
const MIN_SCORE = 0.5;
/** Below this confidence a read digit is reported as uncertain. */
export const UNCERTAIN_DIGIT_CONFIDENCE = 0.5;
/** A best match this far ahead of the second best is full confidence. */
const FULL_MARGIN = 0.25;

export interface SheetNumberResult {
  sheetNumber: SheetNumberReading;
  /** Mean best score of the digits, to compare one orientation with another. */
  score: number;
}

/**
 * Reads the six E-13B digits by matching each cell against the ten digit
 * templates rendered from the printer's font. The cells are warped out of the
 * photo at the templates' scale, so a match needs no resizing.
 */
export const readSheetNumber = ({
  cv,
  scope,
  grey,
  corners,
  orientation,
  direction,
}: {
  cv: CV;
  scope: MatScope;
  grey: Mat;
  corners: SheetCorners;
  orientation: Orientation;
  direction: BallotSheetDirection;
}): SheetNumberResult => {
  const { scale } = MICR_TEMPLATES;
  const cells = getBallotSheetNumberDigitBoxes(direction);
  const region = expandBox(unionBox(cells), SEARCH_MARGIN);
  const warped = warpRegion({
    cv,
    scope,
    source: grey,
    corners,
    orientation,
    region,
    scale,
  });
  cv.GaussianBlur(warped, warped, new cv.Size(0, 0), BLUR * scale);

  const templates = getTemplateMats(cv, scope);
  const result = scope.track(new cv.Mat());
  // Every offset of every digit template in every cell's search window.
  const maps = cells.map((cell) => {
    const window = expandBox(cell, SEARCH_MARGIN);
    const roi = scope.track(
      warped.roi(
        new cv.Rect(
          Math.round((window.x - region.x) * scale),
          Math.round((window.y - region.y) * scale),
          Math.round(window.width * scale),
          Math.round(window.height * scale),
        ),
      ),
    );

    return templates.map((template): CorrelationMap => {
      cv.matchTemplate(roi, template, result, cv.TM_CCOEFF_NORMED);

      return {
        width: result.cols,
        // A blank window correlates as NaN.
        scores: Float32Array.from(result.data32F, (score) =>
          Number.isFinite(score) ? score : 0,
        ),
      };
    });
  });
  const offset = findCommonOffset(maps);
  const digits = maps.map((cellMaps) =>
    toDigit(
      cellMaps.map((map) =>
        peakNear(map, offset, Math.round(DIGIT_SLACK * scale)),
      ),
    ),
  );

  const values = digits.map(({ value }) => value);

  return {
    sheetNumber: {
      value: values.every((value) => value !== null)
        ? Number(values.join(''))
        : null,
      digits: digits.map(({ value, confidence }) => ({ value, confidence })),
    },
    score:
      digits.reduce((sum, { score }) => sum + score, 0) /
      Math.max(1, digits.length),
  };
};

interface CorrelationMap {
  width: number;
  scores: Float32Array;
}

/**
 * The offset where the six cells together match best. The digits were
 * printed in one line and move together, so a digit cannot match a
 * neighbour's shape at an offset the others do not share.
 */
const findCommonOffset = (maps: CorrelationMap[][]): number => {
  const length = maps[0]?.[0]?.scores.length ?? 0;
  let best = { index: 0, score: -Infinity };

  for (let index = 0; index < length; index += 1) {
    const score = maps.reduce(
      (sum, cellMaps) =>
        sum + Math.max(...cellMaps.map(({ scores }) => scores[index] ?? 0)),
      0,
    );

    if (score > best.score) {
      best = { index, score };
    }
  }

  return best.index;
};

/** The best score within `slack` pixels of `index`. */
const peakNear = (
  { width, scores }: CorrelationMap,
  index: number,
  slack: number,
): number => {
  const height = scores.length / width;
  const column = index % width;
  const row = Math.floor(index / width);
  let best = 0;

  for (
    let y = Math.max(0, row - slack);
    y <= Math.min(height - 1, row + slack);
    y += 1
  ) {
    for (
      let x = Math.max(0, column - slack);
      x <= Math.min(width - 1, column + slack);
      x += 1
    ) {
      best = Math.max(best, scores[y * width + x] ?? 0);
    }
  }

  return best;
};

const toDigit = (
  scores: number[],
): { value: number | null; confidence: number; score: number } => {
  const ranked = scores
    .map((score, digit) => ({ score, digit }))
    .sort((first, second) => second.score - first.score);
  const best = ranked[0] ?? { score: 0, digit: 0 };
  const second = ranked[1] ?? { score: 0, digit: 0 };
  const confidence =
    clamp(best.score) * clamp((best.score - second.score) / FULL_MARGIN);

  return {
    value: best.score >= MIN_SCORE ? best.digit : null,
    confidence: Math.round(confidence * 1000) / 1000,
    score: best.score,
  };
};

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** The template bytes, decoded once: a read without a QR code matches four times. */
let templateBytes: Uint8Array[] | undefined;

const getTemplateMats = (cv: CV, scope: MatScope): Mat[] =>
  (templateBytes ??= MICR_TEMPLATES.digits.map(decodeBase64)).map((bytes) => {
    const template = scope.track(
      cv.matFromArray(
        MICR_TEMPLATES.height,
        MICR_TEMPLATES.width,
        cv.CV_8UC1,
        bytes,
      ),
    );

    cv.GaussianBlur(
      template,
      template,
      new cv.Size(0, 0),
      BLUR * MICR_TEMPLATES.scale,
    );

    return template;
  });

const decodeBase64 = (encoded: string): Uint8Array =>
  Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
