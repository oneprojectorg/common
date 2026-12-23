'use client';

import { cn } from '@op/sense/lib/utils';
import type { CSSProperties } from 'react';

import { useTranslations } from '@/lib/i18n';

import { BALLOT_SHEET_PAGE } from './ballotSheetGeometry';
import { formatBallotSheetNumber } from './ballotSheetNumber';

/**
 * The photo of one ballot: the straightened sheet once read, else the photo
 * as taken. Named by its sheet number for a screen reader.
 */
export const ScanPhoto = ({
  src,
  ballotNumber,
  className,
}: {
  src: string | null;
  ballotNumber: number | null;
  className?: string;
}) => {
  const t = useTranslations('paperBallot');
  const alt =
    ballotNumber === null
      ? t('photoAltUnread')
      : t('photoAlt', { number: formatBallotSheetNumber(ballotNumber) });

  return (
    <div
      className={cn(
        'w-full overflow-hidden rounded-lg border bg-muted',
        className,
      )}
      style={SHEET_ASPECT_STYLE}
    >
      {src ? (
        <img src={src} alt={alt} className="size-full object-contain" />
      ) : (
        <div role="img" aria-label={alt} className="size-full" />
      )}
    </div>
  );
};

/** A list's thumbnail; decorative, as the row names the sheet. */
export const ScanThumbnail = ({ src }: { src: string | null }) => (
  <div
    className="w-10 shrink-0 overflow-hidden rounded-sm border bg-muted"
    style={SHEET_ASPECT_STYLE}
  >
    {src ? (
      <img src={src} alt="" loading="lazy" className="size-full object-cover" />
    ) : null}
  </div>
);

const SHEET_ASPECT_STYLE: CSSProperties = {
  aspectRatio: `${BALLOT_SHEET_PAGE.width} / ${BALLOT_SHEET_PAGE.height}`,
};
