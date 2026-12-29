import { BALLOT_SHEET_REGISTRATION_MARK } from '@op/types/externalBallotSheet';

import { MARK_CENTERS, type Point, type SheetCorners } from './geometry';
import type { CV, Mat, MatScope } from './openCv';

/** The marks are looked for on a copy this long on its long edge. */
const SEARCH_LONG_EDGE = 1200;
/** Only the largest square blobs are tried as marks. */
const MAX_CANDIDATES = 16;

interface MarkCandidate extends Point {
  area: number;
}

const MARK_SPAN = {
  width: (MARK_CENTERS[1]?.x ?? 0) - (MARK_CENTERS[0]?.x ?? 0),
  height: (MARK_CENTERS[3]?.y ?? 0) - (MARK_CENTERS[0]?.y ?? 0),
};
/** Short over long side of the rectangle through the mark centres. */
const MARK_ASPECT = MARK_SPAN.width / MARK_SPAN.height;
/** Side of a mark over the side of a square as large as the sheet between the marks. */
const MARK_SIZE_RATIO =
  BALLOT_SHEET_REGISTRATION_MARK.size /
  Math.sqrt(MARK_SPAN.width * MARK_SPAN.height);

/**
 * Finds the four registration marks: solid squares, the largest of a similar
 * size whose centres make a quadrilateral of the sheet's proportions. Returns
 * their centres in image pixels, clockwise from the one nearest the image's
 * top-left, with the sheet's long edges between the first and the last, or
 * null when no such four are found.
 */
export const findSheetCorners = ({
  cv,
  scope,
  grey,
}: {
  cv: CV;
  scope: MatScope;
  grey: Mat;
}): SheetCorners | null => {
  const factor = Math.min(1, SEARCH_LONG_EDGE / Math.max(grey.cols, grey.rows));
  const small = scope.track(new cv.Mat());

  cv.resize(
    grey,
    small,
    new cv.Size(Math.round(grey.cols * factor), Math.round(grey.rows * factor)),
    0,
    0,
    cv.INTER_AREA,
  );

  const candidates = findSquareBlobs({ cv, scope, image: small });
  const quad = pickSheetQuad(candidates);

  return quad === null
    ? null
    : toSheetOrder(quad.map(({ x, y }) => ({ x: x / factor, y: y / factor })));
};

const findSquareBlobs = ({
  cv,
  scope,
  image,
}: {
  cv: CV;
  scope: MatScope;
  image: Mat;
}): MarkCandidate[] => {
  // A window much wider than a mark keeps a mark dark to its middle.
  const blockSize = Math.round(Math.max(image.cols, image.rows) / 8) | 1;
  const binary = scope.track(new cv.Mat());

  cv.adaptiveThreshold(
    image,
    binary,
    255,
    cv.ADAPTIVE_THRESH_MEAN_C,
    cv.THRESH_BINARY_INV,
    blockSize,
    25,
  );

  const contours = scope.track(new cv.MatVector());
  const hierarchy = scope.track(new cv.Mat());

  cv.findContours(
    binary,
    contours,
    hierarchy,
    cv.RETR_CCOMP,
    cv.CHAIN_APPROX_SIMPLE,
  );

  const imageArea = image.cols * image.rows;
  const candidates: MarkCandidate[] = [];

  for (let index = 0; index < contours.size(); index += 1) {
    const contour = scope.track(contours.get(index));
    // [next, previous, first child, parent]: a mark is an outer contour with no hole.
    const hasHole = hierarchy.data32S[index * 4 + 2] !== -1;
    const isOuter = hierarchy.data32S[index * 4 + 3] === -1;
    const area = cv.contourArea(contour);

    if (hasHole || !isOuter || area < 20 || area > imageArea * 0.01) {
      continue;
    }

    const approx = scope.track(new cv.Mat());

    cv.approxPolyDP(contour, approx, cv.arcLength(contour, true) * 0.08, true);

    const box = cv.minAreaRect(contour);
    const boxArea = box.size.width * box.size.height;
    const aspect =
      Math.min(box.size.width, box.size.height) /
      Math.max(box.size.width, box.size.height);

    if (
      approx.rows !== 4 ||
      !cv.isContourConvex(approx) ||
      area / boxArea < 0.8 ||
      aspect < 0.6
    ) {
      continue;
    }

    const moments: { m00: number; m10: number; m01: number } =
      cv.moments(contour);

    candidates.push({
      x: moments.m10 / moments.m00,
      y: moments.m01 / moments.m00,
      area,
    });
  }

  return candidates
    .sort((first, second) => second.area - first.area)
    .slice(0, MAX_CANDIDATES);
};

/** The four candidates of a similar size that span the largest sheet-shaped quadrilateral. */
const pickSheetQuad = (candidates: MarkCandidate[]): MarkCandidate[] | null => {
  let best: { quad: MarkCandidate[]; area: number } | null = null;
  const count = candidates.length;

  for (let a = 0; a < count; a += 1) {
    for (let b = a + 1; b < count; b += 1) {
      for (let c = b + 1; c < count; c += 1) {
        for (let d = c + 1; d < count; d += 1) {
          const quad = clockwise(
            [a, b, c, d].flatMap((index) => candidates[index] ?? []),
          );
          const area = getSheetQuadArea(quad);

          if (area !== null && (best === null || area > best.area)) {
            best = { quad, area };
          }
        }
      }
    }
  }

  return best?.quad ?? null;
};

/** The area of a quadrilateral that can be the sheet; null when it cannot. */
const getSheetQuadArea = (quad: MarkCandidate[]): number | null => {
  const areas = quad.map(({ area }) => area);

  if (quad.length !== 4 || Math.max(...areas) > Math.min(...areas) * 3) {
    return null;
  }

  const sides = quad.map((point, index) =>
    distance(point, quad[(index + 1) % 4] ?? point),
  );
  const [top = 0, right = 0, bottom = 0, left = 0] = sides;
  const across = (top + bottom) / 2;
  const down = (right + left) / 2;
  const aspect = Math.min(across, down) / Math.max(across, down);
  const area = polygonArea(quad);
  const markSize = Math.sqrt(
    areas.reduce((sum, value) => sum + value, 0) / areas.length,
  );
  const sizeRatio = markSize / Math.sqrt(area);

  // Perspective changes both ratios; these bounds allow a steep phone photo.
  const isSheet =
    Math.abs(aspect - MARK_ASPECT) < 0.2 &&
    sizeRatio > MARK_SIZE_RATIO * 0.5 &&
    sizeRatio < MARK_SIZE_RATIO * 2 &&
    isConvex(quad);

  return isSheet ? area : null;
};

/** Clockwise on screen (y grows down), starting at the point nearest the top-left. */
const clockwise = <T extends Point>(points: T[]): T[] => {
  const cx = points.reduce((sum, { x }) => sum + x, 0) / points.length;
  const cy = points.reduce((sum, { y }) => sum + y, 0) / points.length;
  const sorted = [...points].sort(
    (first, second) =>
      Math.atan2(first.y - cy, first.x - cx) -
      Math.atan2(second.y - cy, second.x - cx),
  );
  const start = sorted.reduce(
    (best, point, index) =>
      point.x + point.y < (sorted[best]?.x ?? 0) + (sorted[best]?.y ?? 0)
        ? index
        : best,
    0,
  );

  return [...sorted.slice(start), ...sorted.slice(0, start)];
};

/**
 * Puts the sheet's short edge first: a sheet photographed lying on its side
 * starts at its other corner, and the QR code later tells 0° from 180°.
 */
const toSheetOrder = (points: Point[]): SheetCorners | null => {
  const [first, second, third, fourth] = points;

  if (!first || !second || !third || !fourth) {
    return null;
  }

  return distance(first, second) <= distance(second, third)
    ? [first, second, third, fourth]
    : [second, third, fourth, first];
};

const distance = (first: Point, second: Point): number =>
  Math.hypot(first.x - second.x, first.y - second.y);

const polygonArea = (points: Point[]): number =>
  Math.abs(
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length] ?? point;

      return sum + point.x * next.y - next.x * point.y;
    }, 0),
  ) / 2;

const isConvex = (points: Point[]): boolean => {
  const signs = points.map((point, index) => {
    const next = points[(index + 1) % points.length] ?? point;
    const after = points[(index + 2) % points.length] ?? point;

    return Math.sign(
      (next.x - point.x) * (after.y - next.y) -
        (next.y - point.y) * (after.x - next.x),
    );
  });

  return signs.every((sign) => sign === signs[0] && sign !== 0);
};
