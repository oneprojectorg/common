'use client';

import type { LocationData } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { useState } from 'react';
import { LuMapPin, LuPencil, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { LocationSearchField } from '@/components/decisions/location/LocationSearchField';
import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { useMapStyleUrl } from '@/components/decisions/location/mapConfig';

export function ProjectLocationField({
  value,
  onChange,
}: {
  value: LocationData | null;
  onChange: (value: LocationData | null) => void;
}) {
  const t = useTranslations('projects.createWizard');
  const styleUrl = useMapStyleUrl();
  const [isChanging, setIsChanging] = useState(false);

  const search = (
    <LocationSearchField
      placeholder={t('locationSearchPlaceholder')}
      onSelect={(location) => {
        onChange(location);
        setIsChanging(false);
      }}
    />
  );

  if (!value) {
    return search;
  }

  const place =
    value.address ?? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-lg border bg-background">
        <MapCanvas
          styleUrl={styleUrl}
          center={{ lng: value.lng, lat: value.lat }}
          marker={{ lng: value.lng, lat: value.lat }}
          ariaLabel={t('locationMapLabel', { place })}
          className="border-b sm:h-44"
        />
        <div className="flex items-center gap-2 py-1 ps-3 pe-1">
          <LuMapPin className="size-4 shrink-0" aria-hidden />
          <span dir="auto" className="min-w-0 flex-1 text-sm">
            {place}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('locationRemoveAction', { place })}
            onClick={() => {
              onChange(null);
              setIsChanging(false);
            }}
          >
            <LuX aria-hidden />
          </Button>
        </div>
      </div>
      {isChanging ? (
        search
      ) : (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setIsChanging(true)}>
            <LuPencil aria-hidden />
            {t('locationChangeAction')}
          </Button>
        </div>
      )}
    </div>
  );
}
