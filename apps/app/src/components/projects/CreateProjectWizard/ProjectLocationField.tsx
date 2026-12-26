'use client';

import type { LocationData } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { useEffect, useRef, useState } from 'react';
import { LuMapPin, LuPencil, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { LocationSearchField } from '@/components/decisions/location/LocationSearchField';
import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { getLocationLabel } from '@/components/decisions/location/getLocationLabel';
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
        resultLayout="place"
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

  const place = getLocationLabel(value);

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden rounded-lg border bg-background">
        <MapCanvas
          styleUrl={styleUrl}
          center={{ lng: value.lng, lat: value.lat }}
          marker={{ lng: value.lng, lat: value.lat }}
          ariaLabel={t('locationMapLabel', { place })}
          className="h-42 sm:h-42"
        />
      </div>
      <div className="flex min-h-8 items-center gap-2 text-base">
        <LuMapPin
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
        <span dir="auto" className="min-w-0 flex-1">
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
          className="text-muted-foreground"
        >
          <LuX aria-hidden />
        </Button>
      </div>
      {isChanging ? (
        search
      ) : (
        <div>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="-ms-3 text-primary"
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
