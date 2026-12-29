import {
  BALLOT_SHEET_PAGE,
  type BallotSheetBox,
  type BallotSheetDirection,
  getBallotSheetQrCodeBox,
} from '@op/types/externalBallotSheet';
import jsQR from 'jsqr';

import { expandBox, type Orientation } from './geometry';

export interface QrCodeFinding {
  url: string;
  orientation: Orientation;
  direction: BallotSheetDirection;
}

/** White space around the code to read with it: the sheet prints no quiet zone of its own. */
const QUIET_ZONE = 12;

/** Where the code can stand on a page warped as if upright, and what each place means. */
const QR_PLACES: (Omit<QrCodeFinding, 'url'> & { box: BallotSheetBox })[] = (
  ['ltr', 'rtl'] as const
).flatMap((direction) => {
  const box = getBallotSheetQrCodeBox(direction);

  return [
    { direction, orientation: 0, box },
    {
      direction,
      orientation: 180,
      box: {
        ...box,
        x: BALLOT_SHEET_PAGE.width - box.x - box.width,
        y: BALLOT_SHEET_PAGE.height - box.y - box.height,
      },
    },
  ];
});

/**
 * Looks for the QR code where each orientation and direction would put it.
 * The code stands at the top inline-end corner of the upright sheet, so where
 * it is found says both how the sheet lies and which way it reads.
 */
export const findQrCode = ({
  page,
  width,
  scale,
}: {
  /** The page warped as if upright, one grey byte per pixel. */
  page: Uint8Array;
  width: number;
  scale: number;
}): QrCodeFinding | null => {
  for (const { box, ...place } of QR_PLACES) {
    const crop = cropRgba({
      page,
      width,
      box: scaleBox(expandBox(box, QUIET_ZONE), scale),
    });
    const code = jsQR(crop.data, crop.width, crop.height, {
      inversionAttempts: 'dontInvert',
    });

    if (code !== null) {
      return { url: code.data, ...place };
    }
  }

  return null;
};

/** Whether a decoded URL is the decision's, ignoring a trailing slash and the case of the host. */
export const isDecisionUrl = (url: string, decisionUrl: string): boolean => {
  const normalize = (value: string) => {
    const trimmed = stripTrailingSlashes(value.trim());

    try {
      const parsed = new URL(trimmed);

      return `${parsed.protocol}//${parsed.host}${stripTrailingSlashes(parsed.pathname)}${parsed.search}`;
    } catch {
      return trimmed;
    }
  };

  return normalize(url) === normalize(decisionUrl);
};

/**
 * A scan of the string rather than `/\/+$/`: the regex backtracks once per
 * slash on a run of slashes that does not reach the end, and the value is
 * whatever the QR code held.
 */
const stripTrailingSlashes = (value: string): string => {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }

  return value.slice(0, end);
};

const scaleBox = (box: BallotSheetBox, scale: number): BallotSheetBox => ({
  x: Math.round(box.x * scale),
  y: Math.round(box.y * scale),
  width: Math.round(box.width * scale),
  height: Math.round(box.height * scale),
});

const cropRgba = ({
  page,
  width,
  box,
}: {
  page: Uint8Array;
  width: number;
  box: BallotSheetBox;
}): { data: Uint8ClampedArray; width: number; height: number } => {
  const data = new Uint8ClampedArray(box.width * box.height * 4);
  const height = page.length / width;

  for (let row = 0; row < box.height; row += 1) {
    for (let column = 0; column < box.width; column += 1) {
      const x = box.x + column;
      const y = box.y + row;
      const value =
        x >= 0 && y >= 0 && x < width && y < height
          ? (page[y * width + x] ?? 255)
          : 255;
      const offset = (row * box.width + column) * 4;

      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }

  return { data, width: box.width, height: box.height };
};
