'use client';

import {
  type LngLat,
  Map,
  type MapBounds,
  MapMarker,
  type MapMarkerTone,
} from '@op/sense/Map';
import { useMemo } from 'react';

export interface ProjectMapPin {
  id: string;
  /** The project's name, the pin's accessible name. */
  label: string;
  lng: number;
  lat: number;
  tone: MapMarkerTone;
}

export interface ProjectsMapCanvasProps {
  styleUrl: string;
  pins: ProjectMapPin[];
  /** The camera when there is no pin to fit. */
  fallbackView: { center: LngLat; zoom: number };
  /** Centers the camera on this place instead of fitting every pin. */
  focus?: LngLat;
  selectedId: string | null;
  highlightedId: string | null;
  onPinClick: (id: string) => void;
  ariaLabel: string;
  className?: string;
}

/** The zoom the camera takes on a place a link focuses. */
const FOCUS_ZOOM = 14;

/**
 * The map of a process's projects: one pin per located project, in the colour
 * of its status. Load it through `dynamicProjectsMap`, which keeps
 * `maplibre-gl` out of the server bundle.
 */
export default function ProjectsMapCanvas({
  styleUrl,
  pins,
  fallbackView,
  focus,
  selectedId,
  highlightedId,
  onPinClick,
  ariaLabel,
  className,
}: ProjectsMapCanvasProps) {
  const bounds = useMemo(() => getPinsBounds(pins), [pins]);

  return (
    <Map
      styleUrl={styleUrl}
      center={focus ?? fallbackView.center}
      zoom={focus ? FOCUS_ZOOM : fallbackView.zoom}
      bounds={focus ? null : bounds}
      ariaLabel={ariaLabel}
      className={className}
    >
      {pins.map((pin) => (
        <MapMarker
          key={pin.id}
          longitude={pin.lng}
          latitude={pin.lat}
          tone={pin.tone}
          label={pin.label}
          isActive={selectedId === pin.id || highlightedId === pin.id}
          onClick={() => onPinClick(pin.id)}
        />
      ))}
    </Map>
  );
}

const getPinsBounds = (pins: ProjectMapPin[]): MapBounds | null => {
  if (pins.length === 0) {
    return null;
  }

  const lngs = pins.map(({ lng }) => lng);
  const lats = pins.map(({ lat }) => lat);

  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
};
