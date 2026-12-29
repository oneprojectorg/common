/**
 * Node-only helpers for the scripts that render the MICR templates and the
 * test fixtures with Chromium. Not part of the package entry.
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { PNG } from 'pngjs';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const APP_ROOT = `${REPO_ROOT}apps/app/`;
const STYLES_ROOT = `${REPO_ROOT}packages/styles/`;
const MICR_FONT = `${APP_ROOT}src/app/fonts/gnumicr/GnuMICR.ttf`;

/**
 * Chromium for Playwright. Set `CHROMIUM_PATH` when the browser that
 * `playwright-core` expects is not installed, for example
 * `/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`.
 */
export const launchChromium = (): Promise<Browser> =>
  chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

/** The E-13B face the app prints the sheet number in, as an `@font-face` rule. */
export const getMicrFontFace = async (): Promise<string> => {
  const font = await readFile(MICR_FONT);

  return `@font-face { font-family: 'GnuMICR'; src: url(data:font/ttf;base64,${font.toString('base64')}) format('truetype'); }`;
};

/**
 * The CSS the printed sheet gets in the app: the print components and the
 * sheet styles of `@op/styles`, read from their source files, with the colour
 * tokens they use and the parts of Tailwind's preflight that change their
 * layout. The text faces are local stand-ins: the app's Roboto comes from
 * Google Fonts, and no fixture reads the text. The MICR face is the app's.
 */
export const getSheetCss = async (): Promise<string> => {
  const [tokens, theme, print, sheet, micrFontFace] = await Promise.all([
    readFile(`${STYLES_ROOT}tokens.css`, 'utf8'),
    readFile(`${STYLES_ROOT}theme.css`, 'utf8'),
    readFile(`${STYLES_ROOT}print.css`, 'utf8'),
    readFile(`${STYLES_ROOT}ballot-sheet.css`, 'utf8'),
    getMicrFontFace(),
  ]);
  const colors = tokens.match(/--color-[a-z]+-\d+:\s*[^;]+;/g) ?? [];
  const muted = theme.match(/--muted:\s*[^;]+;/)?.[0] ?? '';

  return [
    micrFontFace,
    `:root { ${colors.join(' ')} ${muted} --color-white: #fff; --color-black: #000;`,
    `--font-sans: 'DejaVu Sans', sans-serif; --font-serif: 'DejaVu Serif', serif; --font-print-machine-number: 'GnuMICR'; }`,
    PREFLIGHT,
    print,
    sheet,
  ].join('\n');
};

// In the base layer, as in Tailwind, so the sheet's component layer wins over it.
const PREFLIGHT = `
@layer base, components;
@layer base {
*, ::before, ::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid; }
html { line-height: 1.5; -webkit-text-size-adjust: 100%; }
body { margin: 0; background: #fff; }
h1, h2, h3, h4, h5, h6 { font-size: inherit; font-weight: inherit; }
ol, ul { list-style: none; }
table { text-indent: 0; border-color: inherit; border-collapse: collapse; }
img, svg { display: block; vertical-align: middle; }
}
`;

/** Decodes a PNG to one grey byte per pixel. */
export const pngToGrey = (
  png: Buffer,
): { width: number; height: number; data: Uint8Array } => {
  const { width, height, data } = PNG.sync.read(png);
  const grey = new Uint8Array(width * height);

  for (let index = 0; index < grey.length; index += 1) {
    grey[index] = Math.round(
      0.299 * (data[index * 4] ?? 0) +
        0.587 * (data[index * 4 + 1] ?? 0) +
        0.114 * (data[index * 4 + 2] ?? 0),
    );
  }

  return { width, height, data: grey };
};

/** Encodes grey bytes as a greyscale PNG, a third of the size of RGBA. */
export const greyToPng = ({
  width,
  height,
  data,
}: {
  width: number;
  height: number;
  data: Uint8Array;
}): Buffer => {
  const png = new PNG({ width, height, colorType: 0, inputColorType: 0 });

  png.data = Buffer.from(data);

  return PNG.sync.write(png, { colorType: 0, inputColorType: 0 });
};
