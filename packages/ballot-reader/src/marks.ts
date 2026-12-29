import type { ExternalBallotReading } from '@op/types/externalBallotScan';
import {
  BALLOT_SHEET_TABLE,
  type BallotSheetCircle,
} from '@op/types/externalBallotSheet';

type Mark = ExternalBallotReading['marks'][number];

/** Above this share of dark pixels a circle is filled. */
export const FILLED_RATIO = 0.45;
/** Below this share a circle is empty; between the two it is ambiguous. */
export const EMPTY_RATIO = 0.15;
/** An empty circle with this share of faint ink holds a stray mark, such as a pencil cross. */
export const STRAY_RATIO = 0.12;

/** Ink darker than this share of the paper counts towards the fill. */
const DARK = 0.5 * 255;
/** Ink darker than this share of the paper counts towards a stray mark. */
const FAINT = 0.85 * 255;
/** The measured disc stops short of the printed outline, in page pixels. */
const INNER_RADIUS =
  BALLOT_SHEET_TABLE.circleDiameter / 2 -
  BALLOT_SHEET_TABLE.circleStrokeWidth -
  1.5;
/** The outline the alignment search fits, in page pixels. */
const RING = {
  inner:
    BALLOT_SHEET_TABLE.circleDiameter / 2 -
    BALLOT_SHEET_TABLE.circleStrokeWidth,
  outer: BALLOT_SHEET_TABLE.circleDiameter / 2,
};
/** How far the circles may stand from where the homography puts them, in page pixels. */
const ALIGN_RANGE = 4;

export interface MarkMeasure extends Mark {
  /** Whether faint ink, not enough to fill, marks the circle. */
  isStray: boolean;
}

/**
 * Measures every circle of the layout on the rectified page: the share of
 * dark pixels in the disc inside the printed outline. The outline is left
 * out, so an empty circle measures near 0 and a filled one near 1. The whole
 * layout is first nudged to where the printed outlines are darkest, which
 * takes up what the four corner marks leave of the registration error.
 */
export const measureMarks = ({
  page,
  width,
  scale,
  circles,
}: {
  /** The rectified page divided by its paper: 255 is paper, 0 is black. */
  page: Uint8Array;
  width: number;
  scale: number;
  circles: BallotSheetCircle[];
}): MarkMeasure[] => {
  const image = { page, width, height: page.length / width, scale };
  const offset = findAlignment(image, circles);

  return circles.map(({ proposalId, rowIndex, rankIndex, x, y }) => {
    const center = { x: (x + offset.x) * scale, y: (y + offset.y) * scale };
    const fillRatio = shareBelow(image, center, 0, INNER_RADIUS, DARK);
    const faintRatio = shareBelow(image, center, 0, INNER_RADIUS, FAINT);
    const isStray = fillRatio < EMPTY_RATIO && faintRatio >= STRAY_RATIO;

    return {
      proposalId,
      rowIndex,
      rankIndex,
      fillRatio: Math.round(fillRatio * 1000) / 1000,
      state:
        fillRatio > FILLED_RATIO
          ? 'filled'
          : fillRatio < EMPTY_RATIO && !isStray
            ? 'empty'
            : 'ambiguous',
      isStray,
    };
  });
};

interface PageImage {
  page: Uint8Array;
  width: number;
  height: number;
  scale: number;
}

const findAlignment = (
  image: PageImage,
  circles: BallotSheetCircle[],
): { x: number; y: number } => {
  let best = { x: 0, y: 0, score: -1 };
  const step = 1 / image.scale;

  for (let dy = -ALIGN_RANGE; dy <= ALIGN_RANGE; dy += step) {
    for (let dx = -ALIGN_RANGE; dx <= ALIGN_RANGE; dx += step) {
      const score = circles.reduce(
        (sum, { x, y }) =>
          sum +
          shareBelow(
            image,
            { x: (x + dx) * image.scale, y: (y + dy) * image.scale },
            RING.inner,
            RING.outer,
            DARK,
          ),
        0,
      );

      if (score > best.score) {
        best = { x: dx, y: dy, score };
      }
    }
  }

  return best;
};

/** The share of pixels darker than `threshold` in the ring between two radii, in page pixels. */
const shareBelow = (
  { page, width, height, scale }: PageImage,
  center: { x: number; y: number },
  innerRadius: number,
  outerRadius: number,
  threshold: number,
): number => {
  const inner = (innerRadius * scale) ** 2;
  const outer = (outerRadius * scale) ** 2;
  const reach = Math.ceil(outerRadius * scale);
  let total = 0;
  let dark = 0;

  for (let y = Math.floor(center.y - reach); y <= center.y + reach; y += 1) {
    for (let x = Math.floor(center.x - reach); x <= center.x + reach; x += 1) {
      const distance = (x + 0.5 - center.x) ** 2 + (y + 0.5 - center.y) ** 2;

      if (distance < inner || distance > outer) {
        continue;
      }

      total += 1;

      const value =
        x >= 0 && y >= 0 && x < width && y < height
          ? (page[y * width + x] ?? 255)
          : 255;

      if (value < threshold) {
        dark += 1;
      }
    }
  }

  return total === 0 ? 0 : dark / total;
};
