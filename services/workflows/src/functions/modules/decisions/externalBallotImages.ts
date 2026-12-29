import type { RgbaImage } from '@op/ballot-reader';

/** The long edge of a prepared page: about 150 dpi on a letter sheet, enough for the reader. */
const PREPARED_LONG_EDGE = 1700;

/** PDF pages are rendered at a scanner's 150 dpi; a PDF unit is 1/72 inch. */
const PDF_RENDER_SCALE = 150 / 72;

const PDF_MAGIC = '%PDF-';

/** Whether the bytes are a PDF, by its header rather than the name it was uploaded with. */
export const isPdf = (bytes: Uint8Array): boolean =>
  new TextDecoder().decode(bytes.subarray(0, PDF_MAGIC.length)) === PDF_MAGIC;

/**
 * An uploaded photo or a rendered page as the reader takes it: turned upright
 * by its EXIF orientation and no more than 1700 px on its long edge, as PNG.
 */
export async function prepareScanImage(bytes: Uint8Array): Promise<Uint8Array> {
  const sharp = await loadSharp();

  return sharp(bytes)
    .rotate()
    .resize({
      width: PREPARED_LONG_EDGE,
      height: PREPARED_LONG_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .png()
    .toBuffer();
}

/** A PNG decoded to the RGBA bitmap the reader takes. */
export async function decodeRgbaImage(png: Uint8Array): Promise<RgbaImage> {
  const sharp = await loadSharp();
  const { data, info } = await sharp(png)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length),
  };
}

/** An RGBA bitmap encoded as PNG. */
export async function encodeRgbaPng({
  width,
  height,
  data,
}: RgbaImage): Promise<Uint8Array> {
  const sharp = await loadSharp();

  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/** One page of a PDF rendered as a 150 dpi PNG, and how many pages the PDF has. */
export async function renderPdfPage(
  pdf: Uint8Array,
  pageIndex: number,
): Promise<{ png: Uint8Array; pageCount: number }> {
  const mupdf = await loadMupdf();
  const document = mupdf.Document.openDocument(pdf, 'application/pdf');

  try {
    const page = document.loadPage(pageIndex);
    const pixmap = page.toPixmap(
      mupdf.Matrix.scale(PDF_RENDER_SCALE, PDF_RENDER_SCALE),
      mupdf.ColorSpace.DeviceRGB,
      false,
      true,
    );

    try {
      return { png: pixmap.asPNG(), pageCount: document.countPages() };
    } finally {
      pixmap.destroy();
      page.destroy();
    }
  } finally {
    document.destroy();
  }
}

// MuPDF compiles its WASM when imported; only a PDF upload pays for it.
const loadMupdf = () => import('mupdf');

// sharp binds libvips when imported. Loaded on first use so that every other
// workflow served from the same route still registers and runs when the
// binding cannot load; only a paper ballot read then fails.
const loadSharp = () => import('sharp').then((module) => module.default);
