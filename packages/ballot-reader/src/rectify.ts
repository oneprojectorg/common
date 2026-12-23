import type { BallotSheetBox } from '@op/types/externalBallotSheet';

import { MARK_CENTERS, type Orientation, type SheetCorners } from './geometry';
import type { CV, Mat, MatScope } from './openCv';

/**
 * Warps one region of the upright page out of the photo, at `scale` pixels
 * to the page pixel. The homography comes from the four registration marks:
 * it corrects scale, rotation, skew and perspective in one step. At 180° the
 * marks are matched to the page corners turned half a turn.
 */
export const warpRegion = ({
  cv,
  scope,
  source,
  corners,
  orientation,
  region,
  scale,
}: {
  cv: CV;
  scope: MatScope;
  source: Mat;
  corners: SheetCorners;
  orientation: Orientation;
  region: BallotSheetBox;
  scale: number;
}): Mat => {
  const turn = orientation === 180 ? 2 : 0;
  const targets = corners.map((_, index) => {
    const center = MARK_CENTERS[(index + turn) % 4] ?? { x: 0, y: 0 };

    return [(center.x - region.x) * scale, (center.y - region.y) * scale];
  });
  const from = scope.track(
    cv.matFromArray(
      4,
      1,
      cv.CV_32FC2,
      corners.flatMap((point) => [point.x, point.y]),
    ),
  );
  const to = scope.track(cv.matFromArray(4, 1, cv.CV_32FC2, targets.flat()));
  const transform = scope.track(cv.getPerspectiveTransform(from, to));
  const warped = scope.track(new cv.Mat());
  const white = new cv.Scalar(255, 255, 255, 255);

  cv.warpPerspective(
    source,
    warped,
    transform,
    new cv.Size(
      Math.round(region.width * scale),
      Math.round(region.height * scale),
    ),
    cv.INTER_LINEAR,
    cv.BORDER_CONSTANT,
    white,
  );

  return warped;
};

/**
 * Divides a grey image by its paper: a max filter wider than any ink
 * estimates the paper under every pixel, so shading and a dim photo read as
 * white paper and ink reads as dark, whatever the light.
 */
export const normalizePaper = ({
  cv,
  scope,
  grey,
  inkSize,
}: {
  cv: CV;
  scope: MatScope;
  grey: Mat;
  /** Wider than the widest ink to ignore, in pixels. */
  inkSize: number;
}): Mat => {
  const kernelSize = Math.max(3, Math.round(inkSize) | 1);
  const kernel = scope.track(
    cv.getStructuringElement(
      cv.MORPH_RECT,
      new cv.Size(kernelSize, kernelSize),
    ),
  );
  const paper = scope.track(new cv.Mat());
  const normalized = scope.track(new cv.Mat());

  cv.dilate(grey, paper, kernel);
  cv.divide(grey, paper, normalized, 255);

  return normalized;
};
