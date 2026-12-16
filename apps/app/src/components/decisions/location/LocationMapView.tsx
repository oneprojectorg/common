'use client';

import type { LocationData } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { useIsPrintLayout } from '../PrintLayoutProvider';
import { MapCanvas } from './dynamicMap';
import { useMapStyleUrl } from './mapConfig';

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
  // A printed page gets the address alone: a WebGL map does not print reliably.
  const isPrintLayout = useIsPrintLayout();

  if (!value) {
    return <p className="text-sm text-muted-foreground italic">—</p>;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {isPrintLayout ? null : (
        <MapCanvas
          styleUrl={styleUrl}
          center={{ lng: value.lng, lat: value.lat }}
          marker={{ lng: value.lng, lat: value.lat }}
          ariaLabel={t('locationMapLabel')}
          className="border-b border-border"
        />
      )}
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
