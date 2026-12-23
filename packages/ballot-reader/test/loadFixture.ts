import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import type { BallotReaderBatch, RgbaImage } from '../src/types';
import {
  type FixtureBallot,
  type FixtureCapture,
  FIXTURE_SHEETS,
  getFixtureFileName,
} from './fixtureSpecs';

const FIXTURES_DIR = new URL('./fixtures/', import.meta.url);

/** Decodes a fixture PNG to the RGBA bitmap the reader takes. */
export const loadFixture = (
  ballot: FixtureBallot,
  capture: FixtureCapture,
): RgbaImage => {
  const png = PNG.sync.read(
    readFileSync(
      fileURLToPath(new URL(getFixtureFileName(ballot, capture), FIXTURES_DIR)),
    ),
  );

  return {
    width: png.width,
    height: png.height,
    data: new Uint8ClampedArray(png.data),
  };
};

/** One batch for each fixture sheet printed for the decision. */
export const FIXTURE_BATCHES: BallotReaderBatch[] = Object.entries(
  FIXTURE_SHEETS,
)
  .filter(([key]) => key !== 'otherDecision')
  .map(([key, sheet]) => ({
    id: key,
    firstNumber: sheet.firstNumber,
    lastNumber: sheet.lastNumber,
    snapshot: sheet.snapshot,
    direction: sheet.direction,
  }));
