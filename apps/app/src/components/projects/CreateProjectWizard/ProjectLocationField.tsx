'use client';

import type { LocationData } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { useEffect, useRef, useState } from 'react';
import { LuMapPin, LuPencil, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { LocationSearchField } from '@/components/decisions/location/LocationSearchField';
import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { useMapStyleUrl } from '@/components/decisions/location/mapConfig';

type FocusTarget = 'search' | 'remove';

const SEARCH_INPUT_ID = 'project-location-search';

export function ProjectLocationField({
  value,
  onChange,
  hintId,
  labelId,
  disabled,
}: {
  value: LocationData | null;
  onChange: (value: LocationData | null) => void;
  /** Id of the help text below the field. */
  hintId: string;
  /** Id of the heading that names the search input. */
  labelId: string;
  disabled: boolean;
}) {
  const t = useTranslations('projects.createWizard');
  const styleUrl = useMapStyleUrl();
  const [isChanging, setIsChanging] = useState(false);
  // The control that had focus unmounts, so focus moves to the next one.
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const removeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusTarget === null) {
      return;
    }

    if (focusTarget === 'remove') {
      removeButtonRef.current?.focus();
    } else {
      document.getElementById(SEARCH_INPUT_ID)?.focus();
    }

    setFocusTarget(null);
  }, [focusTarget]);

  const search = (
    // Enter in the search must never submit the wizard form. The combobox
    // handles Enter on a highlighted result before this runs.
    <div
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
        }
      }}
    >
      <LocationSearchField
        inputId={SEARCH_INPUT_ID}
        hintId={hintId}
        labelId={labelId}
        placeholder={t('locationSearchPlaceholder')}
        onSelect={(location) => {
          onChange(location);
          setIsChanging(false);
          setFocusTarget('remove');
        }}
      />
    </div>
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
            ref={removeButtonRef}
            variant="ghost"
            size="icon-sm"
            aria-label={t('locationRemoveAction', { place })}
            disabled={disabled}
            onClick={() => {
              onChange(null);
              setIsChanging(false);
              setFocusTarget('search');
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
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              setIsChanging(true);
              setFocusTarget('search');
            }}
          >
            <LuPencil aria-hidden />
            {t('locationChangeAction')}
          </Button>
        </div>
      )}
    </div>
  );
}
