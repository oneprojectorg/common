'use client';

import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '../../lib/utils';

/** A length in print pixels. Print resolves one CSS pixel to 1/96 inch. */
type PrintLength = number;

interface PrintPageSize {
  width: PrintLength;
  height: PrintLength;
}

// No `ref`: the document needs its own to know when the content is mounted.
interface PrintDocumentProps extends Omit<ComponentProps<'div'>, 'ref'> {
  /**
   * The paper size of every page, for example 816 by 1056 for US Letter. Omit
   * it for content that flows over pages: the reader then picks the paper in
   * the print dialog.
   */
  pageSize?: PrintPageSize;
  /** The margin of every page, as a CSS length such as `'16mm'`. */
  pageMargin?: string;
  /**
   * Called one time after mount, when the fonts and the images of the
   * document are ready to print. Open the print dialog from here.
   */
  onReady?: () => void;
  /** Called for each font or image that did not load. The document still becomes ready. */
  onAssetError?: (error: unknown) => void;
}

interface PrintPageProps extends ComponentProps<'article'> {
  /** The same size as the `pageSize` of the document. */
  size: PrintPageSize;
}

type PrintSectionProps = ComponentProps<'section'>;

interface PrintRegistrationMarksProps {
  /** Side of each square mark. */
  size: PrintLength;
  /** Distance from the edges of the page to each mark. */
  inset: PrintLength;
  className?: string;
}

interface PrintFillCircleProps extends ComponentProps<'span'> {
  /** Outer diameter, stroke included. */
  diameter: PrintLength;
  /** Width of the outline of an empty circle. */
  strokeWidth?: PrintLength;
  /** A filled circle shows the reader what a mark looks like. */
  filled?: boolean;
}

interface PrintMachineNumberProps extends ComponentProps<'p'> {
  /** Size of the E-13B face. Its specified size sets 8 digits to the inch. */
  fontSize: PrintLength;
  /** Height of the line, which is the height of a digit. */
  height: PrintLength;
}

const PRINT_UNITS_PER_INCH = 96;

/**
 * A document that exists only in print: hidden on screen, and the only content
 * of the page when the browser prints. Use it to print something other than
 * the screen the reader looks at, such as a ballot or a receipt. It sets the
 * page while it is mounted and does not open the print dialog; the caller
 * does, after `onReady`.
 *
 * Fill it with `PrintPage`s for fixed sheets, or with `PrintSection`s for
 * content that flows over pages.
 *
 * The children must be present when the document mounts. Put a `Suspense`
 * boundary around the document, not inside it, or `onReady` fires before the
 * content exists.
 */
function PrintDocument({
  pageSize,
  pageMargin = '0',
  onReady,
  onAssetError,
  className,
  children,
  ...props
}: PrintDocumentProps) {
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);
  const onAssetErrorRef = useRef(onAssetError);
  const pageRuleText = getPageRule({ size: pageSize, margin: pageMargin });

  useEffect(() => {
    onReadyRef.current = onReady;
    onAssetErrorRef.current = onAssetError;
  });

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    // An unnamed @page rule applies to the whole document, so it exists only
    // while the print document does. Safari does not support a named page.
    const pageRule = document.createElement('style');
    pageRule.dataset.printPageRule = '';
    pageRule.textContent = pageRuleText;
    document.head.append(pageRule);

    return () => {
      pageRule.remove();
    };
  }, [pageRuleText]);

  useEffect(() => {
    if (container === null) {
      return;
    }

    let isCurrent = true;

    void waitForPrintAssets(container, (error) =>
      onAssetErrorRef.current?.(error),
    ).then(() => {
      if (isCurrent) {
        onReadyRef.current?.();
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [container]);

  if (portalTarget === null) {
    return null;
  }

  return createPortal(
    <div
      {...props}
      ref={setContainer}
      className={cn('print-document', className)}
    >
      {children}
    </div>,
    portalTarget,
  );
}

/**
 * One sheet of paper inside a `PrintDocument`. Each page starts on a new sheet
 * and prints its background colours. Position the content absolutely: the page
 * does not grow, and it clips what does not fit.
 */
function PrintPage({ size, className, style, ...props }: PrintPageProps) {
  return (
    <article
      className={cn('print-page', className)}
      style={{ width: size.width, height: size.height, ...style }}
      {...props}
    />
  );
}

/**
 * A part of a `PrintDocument` whose content flows over as many pages as it
 * needs. Each section after the first starts on a new page, and the section
 * prints its background colours.
 */
function PrintSection({ className, ...props }: PrintSectionProps) {
  return <section className={cn('print-section', className)} {...props} />;
}

/**
 * A black square in each corner of a `PrintPage`. A reader of a scanned page
 * finds the four marks and corrects the scale and the skew of the scan.
 */
function PrintRegistrationMarks({
  size,
  inset,
  className,
}: PrintRegistrationMarksProps) {
  return REGISTRATION_MARK_CORNERS.map(({ id, block, inline }) => (
    <span
      key={id}
      aria-hidden
      className={cn('print-registration-mark', className)}
      style={{ width: size, height: size, [block]: inset, [inline]: inset }}
    />
  ));
}

/**
 * A circle that a person fills with a pen and a reader detects. Empty, it is
 * the target for a mark; `filled`, it is the sample that shows a mark.
 */
function PrintFillCircle({
  diameter,
  strokeWidth,
  filled = false,
  className,
  style,
  ...props
}: PrintFillCircleProps) {
  return (
    <span
      data-filled={filled ? '' : undefined}
      className={cn('print-fill-circle', className)}
      style={{
        width: diameter,
        height: diameter,
        borderWidth: filled ? undefined : strokeWidth,
        ...style,
      }}
      {...props}
    />
  );
}

/**
 * One line set in the E-13B face (MICR), which a reader recognises reliably.
 * The face holds the digits 0 to 9 only: put the digits in a `dir="ltr"` span
 * and any other text in a `PrintMachineNumberCaption`. The app supplies the
 * face through the `--font-print-machine-number` CSS variable.
 */
function PrintMachineNumber({
  fontSize,
  height,
  className,
  style,
  ...props
}: PrintMachineNumberProps) {
  return (
    <p
      className={cn('print-machine-number', className)}
      style={{ height, fontSize, lineHeight: `${height}px`, ...style }}
      {...props}
    />
  );
}

/** Text for people beside the digits of a `PrintMachineNumber`, such as "No.". */
function PrintMachineNumberCaption({
  className,
  ...props
}: ComponentProps<'span'>) {
  return (
    <span
      className={cn('print-machine-number-caption', className)}
      {...props}
    />
  );
}

const REGISTRATION_MARK_CORNERS = [
  { id: 'top-start', block: 'top', inline: 'insetInlineStart' },
  { id: 'top-end', block: 'top', inline: 'insetInlineEnd' },
  { id: 'bottom-start', block: 'bottom', inline: 'insetInlineStart' },
  { id: 'bottom-end', block: 'bottom', inline: 'insetInlineEnd' },
] as const;

/** Without a size, the browser uses the paper the reader picks. */
function getPageRule({
  size,
  margin,
}: {
  size: PrintPageSize | undefined;
  margin: string;
}) {
  const sizeDeclaration = size
    ? `size: ${size.width / PRINT_UNITS_PER_INCH}in ${size.height / PRINT_UNITS_PER_INCH}in; `
    : '';

  return `@page { ${sizeDeclaration}margin: ${margin}; }`;
}

/**
 * The document is not laid out on screen, so the browser has not fetched the
 * faces it uses. This requests each face for the text that is set in it.
 */
async function waitForPrintAssets(
  container: HTMLElement,
  onAssetError: (error: unknown) => void,
) {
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
      onAssetError(result.reason);
    }
  }

  await document.fonts.ready;
}

export {
  PrintDocument,
  PrintFillCircle,
  PrintMachineNumber,
  PrintMachineNumberCaption,
  PrintPage,
  PrintRegistrationMarks,
  PrintSection,
  type PrintDocumentProps,
  type PrintFillCircleProps,
  type PrintMachineNumberProps,
  type PrintPageProps,
  type PrintPageSize,
  type PrintRegistrationMarksProps,
  type PrintSectionProps,
};
