import type { ExternalBallotReading } from '@op/types/externalBallotScan';
import {
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_REGISTRATION_MARK,
  BALLOT_SHEET_TABLE,
  type BallotSheetDirection,
  getBallotSheetLayout,
  getBallotSheetRegistrationMarkBoxes,
} from '@op/types/externalBallotSheet';

import { findSheetCorners } from './corners';
import type { Orientation, SheetCorners } from './geometry';
import { measureMarks } from './marks';
import {
  type CV,
  type Mat,
  type MatScope,
  loadOpenCv,
  withMatScope,
} from './openCv';
import { findQrCode, isDecisionUrl } from './qrCode';
import { normalizePaper, warpRegion } from './rectify';
import { checkBallotRules } from './rules';
import {
  readSheetNumber,
  type SheetNumberResult,
  UNCERTAIN_DIGIT_CONFIDENCE,
} from './sheetNumber';
import type {
  BallotReaderIssue,
  ReadBallotOptions,
  ReadBallotResult,
  RgbaImage,
} from './types';

/** Pixels of the working page to the page pixel: enough for the QR modules and the circles. */
const WORK_SCALE = 2;
const FULL_PAGE = { x: 0, y: 0, ...BALLOT_SHEET_PAGE };

/**
 * Reads one image of a printed ballot sheet: finds the corner marks,
 * straightens the page, turns it upright by its QR code, reads the sheet
 * number, finds the number's batch among `batches`, measures every circle of
 * that batch's layout and checks the ballot's rules. Every problem is an
 * issue in the reading; it throws only when OpenCV fails.
 */
export const readBallot = async (
  image: RgbaImage,
  options: ReadBallotOptions,
): Promise<ReadBallotResult> => {
  const { cv } = await loadOpenCv();

  return withMatScope((scope) => readWithOpenCv({ cv, scope, image, options }));
};

const readWithOpenCv = ({
  cv,
  scope,
  image,
  options,
}: {
  cv: CV;
  scope: MatScope;
  image: RgbaImage;
  options: ReadBallotOptions;
}): ReadBallotResult => {
  const rgba = scope.track(
    cv.matFromArray(image.height, image.width, cv.CV_8UC4, image.data),
  );
  const grey = scope.track(new cv.Mat());

  cv.cvtColor(rgba, grey, cv.COLOR_RGBA2GRAY);

  const corners = findSheetCorners({ cv, scope, grey });

  if (corners === null) {
    return {
      reading: emptyReading(['corners_not_found']),
      batchId: null,
      direction: null,
      rectified: null,
    };
  }

  const issues: BallotReaderIssue[] = [];
  const asIfUpright = warpRegion({
    cv,
    scope,
    source: grey,
    corners,
    orientation: 0,
    region: FULL_PAGE,
    scale: WORK_SCALE,
  });
  const qrCode = findQrCode({
    page: asIfUpright.data,
    width: asIfUpright.cols,
    scale: WORK_SCALE,
  });
  const matchesDecision =
    qrCode === null ? null : isDecisionUrl(qrCode.url, options.decisionUrl);
  const { orientation, direction, number } =
    qrCode === null
      ? pickBySheetNumber({ cv, scope, grey, corners })
      : {
          ...qrCode,
          number: readSheetNumber({ cv, scope, grey, corners, ...qrCode }),
        };

  if (qrCode === null) {
    issues.push('qr_unreadable');
  } else if (matchesDecision === false) {
    issues.push('wrong_decision');
  }

  const page =
    orientation === 0 ? asIfUpright : turnHalfway(cv, scope, asIfUpright);
  const rectified = toRgbaImage(
    warpRegion({
      cv,
      scope,
      source: rgba,
      corners,
      orientation,
      region: FULL_PAGE,
      scale: 1,
    }),
  );
  const reading: ExternalBallotReading = {
    version: 1,
    orientation,
    qr: {
      decoded: qrCode !== null,
      url: qrCode?.url ?? null,
      matchesDecision,
    },
    sheetNumber: number.sheetNumber,
    homography: {
      found: true,
      quality: measureHomographyQuality(page),
    },
    marks: [],
    issues,
  };
  const result = { reading, batchId: null, direction, rectified };
  const { value, digits } = number.sheetNumber;

  // A sheet of another decision is not read further: its number could be one of this decision's.
  if (matchesDecision === false) {
    return result;
  }

  if (value === null) {
    issues.push('number_unreadable');

    return result;
  }

  if (
    digits.some(({ confidence }) => confidence < UNCERTAIN_DIGIT_CONFIDENCE)
  ) {
    issues.push('number_uncertain');
  }

  const batch = options.batches.find(
    ({ firstNumber, lastNumber }) =>
      value >= firstNumber && value <= lastNumber,
  );

  if (!batch) {
    issues.push('number_not_in_batch');

    return result;
  }

  if (batch.direction !== direction) {
    issues.push('direction_mismatch');
  }

  const normalized = normalizePaper({
    cv,
    scope,
    grey: page,
    inkSize: (BALLOT_SHEET_TABLE.circleDiameter + 4) * WORK_SCALE,
  });
  const marks = measureMarks({
    page: normalized.data,
    width: normalized.cols,
    scale: WORK_SCALE,
    circles: getBallotSheetLayout(batch.snapshot, batch.direction).circles,
  });

  if (marks.some(({ state, isStray }) => state === 'ambiguous' && !isStray)) {
    issues.push('ambiguous_mark');
  }

  if (marks.some(({ isStray }) => isStray)) {
    issues.push('stray_mark');
  }

  reading.marks = marks.map(({ isStray: _, ...mark }) => mark);
  issues.push(...checkBallotRules(batch.snapshot, reading.marks));

  return { ...result, batchId: batch.id };
};

/**
 * Without a QR code, reads the sheet number in every orientation and
 * direction and keeps the one whose digits match best: the number box
 * stands in a different corner in each.
 */
const pickBySheetNumber = ({
  cv,
  scope,
  grey,
  corners,
}: {
  cv: CV;
  scope: MatScope;
  grey: Mat;
  corners: SheetCorners;
}): {
  orientation: Orientation;
  direction: BallotSheetDirection;
  number: SheetNumberResult;
} => {
  const tries = ([0, 180] as const).flatMap((orientation) =>
    (['ltr', 'rtl'] as const).map((direction) => ({
      orientation,
      direction,
      number: readSheetNumber({
        cv,
        scope,
        grey,
        corners,
        orientation,
        direction,
      }),
    })),
  );

  return tries.reduce((best, attempt) =>
    attempt.number.score > best.number.score ? attempt : best,
  );
};

/** How solid the four registration marks are where the warp puts them: 1 when every mark pixel is dark. */
const measureHomographyQuality = (page: Mat): number => {
  const inset = 3;
  const shares = getBallotSheetRegistrationMarkBoxes().map((box) => {
    let dark = 0;
    let total = 0;

    for (
      let y = Math.round((box.y + inset) * WORK_SCALE);
      y < (box.y + BALLOT_SHEET_REGISTRATION_MARK.size - inset) * WORK_SCALE;
      y += 1
    ) {
      for (
        let x = Math.round((box.x + inset) * WORK_SCALE);
        x < (box.x + BALLOT_SHEET_REGISTRATION_MARK.size - inset) * WORK_SCALE;
        x += 1
      ) {
        total += 1;
        dark += (page.data[y * page.cols + x] ?? 255) < 128 ? 1 : 0;
      }
    }

    return total === 0 ? 0 : dark / total;
  });

  return (
    Math.round(
      (shares.reduce((sum, share) => sum + share, 0) / shares.length) * 1000,
    ) / 1000
  );
};

const turnHalfway = (cv: CV, scope: MatScope, mat: Mat): Mat => {
  const turned = scope.track(new cv.Mat());

  cv.rotate(mat, turned, cv.ROTATE_180);

  return turned;
};

const toRgbaImage = (mat: Mat): RgbaImage => ({
  width: mat.cols,
  height: mat.rows,
  data: new Uint8ClampedArray(mat.data),
});

const emptyReading = (issues: BallotReaderIssue[]): ExternalBallotReading => ({
  version: 1,
  orientation: 0,
  qr: { decoded: false, url: null, matchesDecision: null },
  sheetNumber: { value: null, digits: [] },
  homography: { found: false, quality: 0 },
  marks: [],
  issues,
});
