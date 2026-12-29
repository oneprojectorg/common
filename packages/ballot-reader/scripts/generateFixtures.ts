import {
  BALLOT_SHEET_PAGE,
  BALLOT_SHEET_UNITS_PER_INCH,
  getBallotSheetLayout,
} from '@op/types/externalBallotSheet';
import { build } from 'esbuild';
/**
 * Renders the test fixtures: the app's `BallotSheet` for each sheet of
 * `test/fixtureSpecs.ts`, filled with pen marks at the circle centres the
 * shared geometry gives, then captured as a scanner or a phone would.
 * Run with `pnpm fixtures`; the PNGs are committed to `test/fixtures/`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Browser } from 'playwright-core';

import {
  type FixtureBallot,
  type FixtureCapture,
  type FixtureCell,
  FIXTURE_BALLOTS,
  FIXTURE_SHEETS,
  getFixtureFileName,
} from '../test/fixtureSpecs';
import {
  APP_ROOT,
  getSheetCss,
  greyToPng,
  launchChromium,
  pngToGrey,
} from './browser';

type RenderBallotSheet = (props: {
  content: FixtureSheetContent;
  sheetNumber: number;
  decisionUrl: string;
  locale: 'en' | 'ar';
}) => string;

type FixtureSheetContent =
  (typeof FIXTURE_SHEETS)[keyof typeof FIXTURE_SHEETS]['snapshot'];

const OUTPUT_DIR = fileURLToPath(new URL('../test/fixtures/', import.meta.url));
const RENDERER = fileURLToPath(
  new URL('./renderBallotSheet.tsx', import.meta.url),
);

/** How each capture is taken from a clean render: the dpi of the render, and the scene it is placed in. */
const CAPTURES: Record<
  FixtureCapture,
  {
    dpi: number;
    viewport: { width: number; height: number };
    background: string;
    sheet: { left: number; top: number; width: number };
    transform?: string;
    filter?: string;
    shade?: string;
  }
> = {
  scan300: {
    dpi: 300,
    viewport: { width: 2550, height: 3300 },
    background: '#fff',
    sheet: { left: 0, top: 0, width: 2550 },
  },
  scan150: {
    dpi: 150,
    viewport: { width: 1275, height: 1650 },
    background: '#fff',
    sheet: { left: 0, top: 0, width: 1275 },
  },
  rotated: {
    dpi: 150,
    viewport: { width: 1395, height: 1770 },
    background: '#fff',
    sheet: { left: 60, top: 60, width: 1275 },
    transform: 'rotate(2.5deg)',
  },
  blurred: {
    dpi: 150,
    viewport: { width: 1275, height: 1650 },
    background: '#fff',
    sheet: { left: 0, top: 0, width: 1275 },
    filter: 'blur(1.4px)',
  },
  upsideDown: {
    dpi: 150,
    viewport: { width: 1275, height: 1650 },
    background: '#fff',
    sheet: { left: 0, top: 0, width: 1275 },
    transform: 'rotate(180deg)',
  },
  phone: {
    dpi: 150,
    viewport: { width: 1275, height: 1700 },
    background: '#7a6a58',
    sheet: { left: 140, top: 200, width: 1000 },
    transform:
      'perspective(1600px) rotateX(8deg) rotateY(-6deg) rotateZ(-3deg)',
    filter: 'blur(0.7px) brightness(0.93) contrast(0.95)',
    shade:
      'linear-gradient(120deg, rgba(0, 0, 0, 0) 25%, rgba(0, 0, 0, 0.4) 100%)',
  },
};

const main = async () => {
  const [renderBallotSheet, css] = await Promise.all([
    bundleRenderer(),
    getSheetCss(),
  ]);
  const browser = await launchChromium();

  try {
    for (const ballot of FIXTURE_BALLOTS) {
      const sheet = FIXTURE_SHEETS[ballot.sheet];
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${renderBallotSheet(
        {
          content: sheet.snapshot,
          sheetNumber: ballot.sheetNumber,
          decisionUrl: sheet.decisionUrl,
          locale: sheet.locale,
        },
      )}${renderPenMarks(ballot)}</body></html>`;
      const cleanByDpi = new Map<number, Buffer>();

      for (const capture of ballot.captures) {
        const { dpi } = CAPTURES[capture];
        const clean =
          cleanByDpi.get(dpi) ?? (await renderClean({ browser, html, dpi }));

        cleanByDpi.set(dpi, clean);

        const captured = pngToGrey(
          await renderCapture({ browser, clean, capture }),
        );

        await writeFile(
          join(OUTPUT_DIR, getFixtureFileName(ballot, capture)),
          greyToPng(captured),
        );
      }
    }
  } finally {
    await browser.close();
  }
};

/** Bundles the renderer against the app's sources, so it renders the component the app prints. */
const bundleRenderer = async (): Promise<RenderBallotSheet> => {
  const outdir = await mkdtemp(join(tmpdir(), 'ballot-fixtures-'));
  const outfile = join(outdir, 'renderBallotSheet.mjs');

  try {
    await build({
      entryPoints: [RENDERER],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      jsx: 'automatic',
      tsconfig: `${APP_ROOT}tsconfig.json`,
      nodePaths: [`${APP_ROOT}node_modules`],
      define: { 'process.env.NODE_ENV': '"production"' },
      banner: {
        js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
      },
      logLevel: 'warning',
    });

    const renderer: unknown = await import(pathToFileURL(outfile).href);

    if (!isRenderer(renderer)) {
      throw new Error('The bundled renderer exports no renderBallotSheet');
    }

    return renderer.renderBallotSheet;
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
};

const isRenderer = (
  value: unknown,
): value is { renderBallotSheet: RenderBallotSheet } =>
  typeof value === 'object' &&
  value !== null &&
  'renderBallotSheet' in value &&
  typeof value.renderBallotSheet === 'function';

/** Pen marks over the sheet, at the circle centres of the shared geometry. */
const renderPenMarks = (ballot: FixtureBallot): string => {
  const sheet = FIXTURE_SHEETS[ballot.sheet];
  const { circles } = getBallotSheetLayout(sheet.snapshot, sheet.direction);
  const centerOf = ({ row, rank }: FixtureCell) => {
    const circle = circles.find(
      ({ rowIndex, rankIndex }) => rowIndex === row && rankIndex === rank,
    );

    if (!circle) {
      throw new Error(
        `${ballot.name} has no circle at row ${row}, rank ${rank}`,
      );
    }

    // A hand is never exactly on the centre.
    return {
      x: circle.x + (((row * 7 + rank * 3) % 5) - 2) * 0.4,
      y: circle.y + (((row * 3 + rank * 5) % 5) - 2) * 0.4,
    };
  };
  const fill = (cell: FixtureCell) => {
    const { x, y } = centerOf(cell);

    return `<div style="position:absolute;left:${x - 9.5}px;top:${y - 9.5}px;width:19px;height:19px;border-radius:47% 53% 50% 48%;background:#16161f;transform:rotate(${cell.row * 37}deg)"></div>`;
  };
  const cross = (cell: FixtureCell, color: string, width: number) => {
    const { x, y } = centerOf(cell);

    return [45, -45]
      .map(
        (angle) =>
          `<div style="position:absolute;left:${x - 8}px;top:${y - width / 2}px;width:16px;height:${width}px;background:${color};transform:rotate(${angle}deg)"></div>`,
      )
      .join('');
  };

  return `<div style="position:absolute;left:0;top:0;width:${BALLOT_SHEET_PAGE.width}px;height:${BALLOT_SHEET_PAGE.height}px">${[
    ...ballot.fills.map(fill),
    ...(ballot.crosses ?? []).map((cell) => cross(cell, '#1c1c28', 2.4)),
    ...(ballot.pencilCrosses ?? []).map((cell) => cross(cell, '#9a9a9a', 1.6)),
  ].join('')}</div>`;
};

/** The filled sheet as a flatbed scanner at `dpi` sees it. */
const renderClean = async ({
  browser,
  html,
  dpi,
}: {
  browser: Browser;
  html: string;
  dpi: number;
}): Promise<Buffer> => {
  const page = await browser.newPage({
    viewport: BALLOT_SHEET_PAGE,
    deviceScaleFactor: dpi / BALLOT_SHEET_UNITS_PER_INCH,
  });

  try {
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    return await page.screenshot({
      clip: { x: 0, y: 0, ...BALLOT_SHEET_PAGE },
    });
  } finally {
    await page.close();
  }
};

/** Places the clean render in the scene of `capture` and photographs it. */
const renderCapture = async ({
  browser,
  clean,
  capture,
}: {
  browser: Browser;
  clean: Buffer;
  capture: FixtureCapture;
}): Promise<Buffer> => {
  const { viewport, background, sheet, transform, filter, shade } =
    CAPTURES[capture];
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });

  try {
    await page.setContent(`<!doctype html><html><body style="margin:0;overflow:hidden;background:${background}">
      <img src="data:image/png;base64,${clean.toString('base64')}" style="position:absolute;left:${sheet.left}px;top:${sheet.top}px;width:${sheet.width}px;transform:${transform ?? 'none'};filter:${filter ?? 'none'}">
      ${shade ? `<div style="position:absolute;inset:0;background:${shade}"></div>` : ''}
    </body></html>`);
    await page.evaluate(() =>
      Promise.all([...document.images].map((image) => image.decode())),
    );

    return await page.screenshot();
  } finally {
    await page.close();
  }
};

await main();
