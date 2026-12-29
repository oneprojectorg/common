import {
  type BallotSheetBox,
  getBallotSheetRegistrationMarkBoxes,
} from '@op/types/externalBallotSheet';

export interface Point {
  x: number;
  y: number;
}

/** The four registration marks in the image: top-left, top-right, bottom-right, bottom-left of the sheet, before its orientation is known. */
export type SheetCorners = [Point, Point, Point, Point];

export type Orientation = 0 | 180;

/** The centres of the registration marks on the upright page, in the order of {@link SheetCorners}. */
export const MARK_CENTERS: Point[] = getBallotSheetRegistrationMarkBoxes().map(
  (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }),
);

/** `box` grown by `margin` on every side. */
export const expandBox = (
  box: BallotSheetBox,
  margin: number,
): BallotSheetBox => ({
  x: box.x - margin,
  y: box.y - margin,
  width: box.width + margin * 2,
  height: box.height + margin * 2,
});

/** The smallest box that holds every box. */
export const unionBox = (boxes: BallotSheetBox[]): BallotSheetBox => {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));

  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
};
