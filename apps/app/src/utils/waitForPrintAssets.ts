import { logger } from '@op/logging/client';

/**
 * Waits until the fonts and images of content that is laid out only in print
 * are loaded. The content is not laid out on screen, so the browser has not
 * fetched the faces it uses or its lazy images. A font or image that fails is
 * logged and does not block the print.
 */
export async function waitForPrintAssets(container: HTMLElement) {
  const textByFont = new Map<string, string>();

  for (const element of container.querySelectorAll<HTMLElement>('*')) {
    const text = [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('');

    if (text.trim() !== '') {
      const { fontStyle, fontWeight, fontSize, fontFamily } =
        getComputedStyle(element);
      const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`;

      textByFont.set(font, (textByFont.get(font) ?? '') + text);
    }
  }

  const images = [...container.querySelectorAll('img')];

  for (const image of images) {
    // A lazy image outside the layout never starts to load.
    image.loading = 'eager';
  }

  const results = await Promise.allSettled([
    ...[...textByFont].map(([font, text]) => document.fonts.load(font, text)),
    ...images.map((image) => image.decode()),
  ]);

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.warn('A font or image for print did not load', {
        error: result.reason,
      });
    }
  }

  await document.fonts.ready;
}
