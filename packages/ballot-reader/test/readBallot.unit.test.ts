import {
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_UNITS_PER_INCH,
  getBallotSheetQrCodeBox,
} from '@op/types/externalBallotSheet';
import { describe, expect, it } from 'vitest';

import { readBallot } from '../src/readBallot';
import type { RgbaImage } from '../src/types';
import {
  DECISION_URL,
  type FixtureBallot,
  FIXTURE_BALLOTS,
  FIXTURE_SHEETS,
} from './fixtureSpecs';
import { FIXTURE_BATCHES, loadFixture } from './loadFixture';

const options = { batches: FIXTURE_BATCHES, decisionUrl: DECISION_URL };

const getBallot = (name: string): FixtureBallot => {
  const ballot = FIXTURE_BALLOTS.find((candidate) => candidate.name === name);

  if (!ballot) {
    throw new Error(`No fixture ballot ${name}`);
  }

  return ballot;
};

const cellKey = ({ row, rank }: { row: number; rank: number }) =>
  `${row}:${rank}`;

const CASES = FIXTURE_BALLOTS.flatMap((ballot) =>
  ballot.captures.map((capture) => ({ ballot, capture })),
);

describe('readBallot', () => {
  it.each(CASES)(
    'reads $ballot.name from a $capture capture',
    async ({ ballot, capture }) => {
      const sheet = FIXTURE_SHEETS[ballot.sheet];
      const { reading, batchId, direction, rectified } = await readBallot(
        loadFixture(ballot, capture),
        options,
      );

      expect(reading.homography).toEqual({
        found: true,
        quality: expect.closeTo(1, 1),
      });
      expect(reading.orientation).toBe(capture === 'upsideDown' ? 180 : 0);
      expect(direction).toBe(sheet.direction);
      expect(reading.qr).toEqual({
        decoded: true,
        url: sheet.decisionUrl,
        matchesDecision: sheet.decisionUrl === DECISION_URL,
      });
      expect(reading.sheetNumber.value).toBe(ballot.sheetNumber);
      expect(reading.sheetNumber.digits).toHaveLength(6);
      expect([...reading.issues].sort()).toEqual([...ballot.issues].sort());
      expect(rectified).toMatchObject(BALLOT_SHEET_PAGE);

      if (ballot.issues.includes('wrong_decision')) {
        expect(batchId).toBeNull();
        expect(reading.marks).toEqual([]);

        return;
      }

      const ambiguous = new Set(
        [...(ballot.crosses ?? []), ...(ballot.pencilCrosses ?? [])].map(
          cellKey,
        ),
      );
      const filled = new Set(ballot.fills.map(cellKey));
      const columns = sheet.snapshot.isRanked ? sheet.snapshot.rankCount : 1;

      expect(batchId).toBe(ballot.sheet);
      expect(reading.marks).toHaveLength(
        sheet.snapshot.proposals.length * columns,
      );

      for (const mark of reading.marks) {
        const key = cellKey({ row: mark.rowIndex, rank: mark.rankIndex });

        expect(mark.proposalId).toBe(
          sheet.snapshot.proposals[mark.rowIndex]?.id,
        );
        expect({ key, state: mark.state }).toEqual({
          key,
          state: filled.has(key)
            ? 'filled'
            : ambiguous.has(key)
              ? 'ambiguous'
              : 'empty',
        });
      }
    },
  );

  it('reports a sheet number that is in none of the batches', async () => {
    const { reading, batchId } = await readBallot(
      loadFixture(getBallot('unranked'), 'scan150'),
      {
        ...options,
        batches: FIXTURE_BATCHES.filter(({ id }) => id !== 'unranked'),
      },
    );

    expect(reading.sheetNumber.value).toBe(127);
    expect(reading.issues).toEqual(['number_not_in_batch']);
    expect(reading.marks).toEqual([]);
    expect(batchId).toBeNull();
  });

  it('flags a batch whose language reads the other way from the sheet', async () => {
    const { reading } = await readBallot(
      loadFixture(getBallot('arabic'), 'scan150'),
      {
        ...options,
        batches: FIXTURE_BATCHES.map((batch) => ({
          ...batch,
          direction: 'ltr' as const,
        })),
      },
    );

    expect(reading.issues).toContain('direction_mismatch');
  });

  it.each([
    { name: 'unranked', capture: 'scan150', orientation: 0 },
    { name: 'unranked', capture: 'upsideDown', orientation: 180 },
    { name: 'arabic', capture: 'scan150', orientation: 0 },
    { name: 'arabic', capture: 'upsideDown', orientation: 180 },
  ] as const)(
    'turns $name upright by its sheet number when the QR code of a $capture capture is gone',
    async ({ name, capture, orientation }) => {
      const ballot = getBallot(name);
      const sheet = FIXTURE_SHEETS[ballot.sheet];
      const image = whiteOutQrCode(
        loadFixture(ballot, capture),
        sheet.direction,
        orientation,
      );
      const { reading, direction } = await readBallot(image, options);

      expect(reading.qr).toEqual({
        decoded: false,
        url: null,
        matchesDecision: null,
      });
      expect(reading.orientation).toBe(orientation);
      expect(direction).toBe(sheet.direction);
      expect(reading.sheetNumber.value).toBe(ballot.sheetNumber);
      expect(reading.issues).toEqual(['qr_unreadable']);
      expect(
        reading.marks
          .filter(({ state }) => state === 'filled')
          .map(({ rowIndex, rankIndex }) =>
            cellKey({ row: rowIndex, rank: rankIndex }),
          ),
      ).toEqual(ballot.fills.map(cellKey));
    },
  );

  it('reports an image without the four corner marks', async () => {
    const blank = {
      width: 400,
      height: 500,
      data: new Uint8ClampedArray(400 * 500 * 4).fill(255),
    };
    const { reading, rectified, batchId } = await readBallot(blank, options);

    expect(reading.issues).toEqual(['corners_not_found']);
    expect(reading.homography.found).toBe(false);
    expect(reading.marks).toEqual([]);
    expect(rectified).toBeNull();
    expect(batchId).toBeNull();
  });
});

/** Paints the QR code of a 150 dpi scan white, where the sheet's orientation puts it. */
const whiteOutQrCode = (
  image: RgbaImage,
  direction: 'ltr' | 'rtl',
  orientation: 0 | 180,
): RgbaImage => {
  const scale = 150 / BALLOT_SHEET_UNITS_PER_INCH;
  const box = getBallotSheetQrCodeBox(direction);
  const upright = {
    x: orientation === 0 ? box.x : BALLOT_SHEET_PAGE.width - box.x - box.width,
    y:
      orientation === 0 ? box.y : BALLOT_SHEET_PAGE.height - box.y - box.height,
  };
  const data = new Uint8ClampedArray(image.data);

  for (
    let y = Math.floor(upright.y * scale);
    y < (upright.y + box.height) * scale;
    y += 1
  ) {
    for (
      let x = Math.floor(upright.x * scale);
      x < (upright.x + box.width) * scale;
      x += 1
    ) {
      data.fill(255, (y * image.width + x) * 4, (y * image.width + x) * 4 + 4);
    }
  }

  return { ...image, data };
};
