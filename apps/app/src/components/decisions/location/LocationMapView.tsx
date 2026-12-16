'use client';

import type { LocationData } from '@op/common/client';
import { useState } from 'react';
import { flushSync } from 'react-dom';

import { useTranslations } from '@/lib/i18n';

import { useIsPrintLayout } from '../PrintLayoutProvider';
import { MapCanvas } from './dynamicMap';
import { getStaticMapImageUrl, useMapStyleUrl } from './mapConfig';

interface LocationMapViewProps {
  value: LocationData | null;
}

/**
 * Read-only location display for a submitted proposal: a map centered on the
 * pin with the resolved address beneath it. Same look as the editable picker
 * minus the search field and pin interactions. The proposal's council district
 * is already stored as a category and shown via the normal category display, so
 * this view needs no live boundary lookup.
 */
export function LocationMapView({ value }: LocationMapViewProps) {
  const t = useTranslations('decisions.proposals');
  const styleUrl = useMapStyleUrl();
  const isPrintLayout = useIsPrintLayout();
  const [hasStaticMapFailed, setHasStaticMapFailed] = useState(false);

  if (!value) {
    return <p className="text-sm text-muted-foreground italic">—</p>;
  }

  const center = { lng: value.lng, lat: value.lat };
  // A printed page gets a static image: a WebGL map does not print reliably,
  // and a print can hold more maps than the browser gives WebGL contexts.
  const staticMapUrl = getStaticMapImageUrl({
    center,
    zoom: MAP_ZOOM,
    width: STATIC_MAP_WIDTH,
    height: STATIC_MAP_HEIGHT,
  });

  let map = null;
  if (!isPrintLayout) {
    map = (
      <MapCanvas
        styleUrl={styleUrl}
        center={center}
        marker={center}
        ariaLabel={t('locationMapLabel')}
        className="border-b border-border"
      />
    );
  } else if (staticMapUrl && !hasStaticMapFailed) {
    map = (
      <img
        src={staticMapUrl}
        alt={t('locationMapLabel')}
        width={STATIC_MAP_WIDTH}
        height={STATIC_MAP_HEIGHT}
        className="h-80 w-full border-b border-border object-cover"
        // Synchronous, so the print that follows the failed load shows the
        // address alone and not a broken image.
        onError={() => flushSync(() => setHasStaticMapFailed(true))}
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {map}
      <div className="flex flex-col gap-0.5 p-4">
        <span dir="auto">
          {value.address ?? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`}
        </span>
        {value.note && (
          <span className="text-sm text-muted-foreground">
            <bdi>{value.note}</bdi>
          </span>
        )}
      </div>
    </div>
  );
}

// The interactive map's default zoom; MapTiler's static zoom uses the same 512 px tiles.
const MAP_ZOOM = 14;
const STATIC_MAP_WIDTH = 640;
const STATIC_MAP_HEIGHT = 320;
