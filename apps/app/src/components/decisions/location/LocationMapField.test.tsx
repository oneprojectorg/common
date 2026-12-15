// @vitest-environment jsdom
import type { LocationData } from '@op/common/client';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { LocationMapField } from './LocationMapField';

const messages = en.decisions.proposals;
const GEONAME = { address: '1 New St', placeId: 'place-new', lat: 3, lng: 4 };

vi.mock('@op/api/client', () => ({
  trpc: {
    decision: { listBoundaryShapes: { useQuery: () => ({ data: undefined }) } },
    taxonomy: {
      reverseGeocode: {
        useQuery: (_input: unknown, { enabled }: { enabled: boolean }) =>
          enabled
            ? { isSuccess: true, data: { geoname: GEONAME } }
            : { isSuccess: false, data: undefined },
      },
    },
  },
}));

vi.mock('./dynamicMap', () => ({
  MapCanvas: ({
    onMapClick,
  }: {
    onMapClick: (lngLat: { lat: number; lng: number }) => void;
  }) => (
    <button onClick={() => onMapClick({ lat: 3, lng: 4 })}>map click</button>
  ),
}));

vi.mock('./LocationSearchField', () => ({
  LocationSearchField: ({
    onSelect,
  }: {
    onSelect: (location: LocationData) => void;
  }) => (
    <button onClick={() => onSelect({ lat: 5, lng: 6, address: 'Picked' })}>
      search pick
    </button>
  ),
}));

vi.mock('./useProjectAreaCheck', () => ({
  useProjectAreaCheck: () => ({ isWithinArea: true }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('LocationMapField', () => {
  it('keeps the note when a map click moves the pin and the address resolves', async () => {
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'map click' }));
    await waitFor(() =>
      expect(latest).toEqual({
        lat: 3,
        lng: 4,
        address: '1 New St',
        placeId: 'place-new',
        placeLat: 3,
        placeLng: 4,
        note: 'x',
      }),
    );
  });

  it('keeps the note when a search result moves the pin', async () => {
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'search pick' }));
    expect(latest).toEqual({ lat: 5, lng: 6, address: 'Picked', note: 'x' });
  });

  it('shows no note input without a limit and still keeps an existing note', async () => {
    renderField({});
    expect(screen.queryByLabelText(messages.locationNoteLabel)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'map click' }));
    await waitFor(() =>
      expect(latest).toMatchObject({ address: '1 New St', note: 'x' }),
    );
  });

  it('keeps the note typed while the browser looks up the position', async () => {
    type SendPosition = (position: {
      coords: { latitude: number; longitude: number };
    }) => void;
    let sendPosition: SendPosition = () => {};
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (onSuccess: SendPosition) => {
          sendPosition = onSuccess;
        },
      },
    });
    renderField();
    await userEvent.click(
      screen.getByRole('button', { name: messages.useMyLocationAction }),
    );
    await userEvent.type(
      screen.getByLabelText(messages.locationNoteLabel),
      'y',
    );
    act(() => sendPosition({ coords: { latitude: 7, longitude: 8 } }));
    await waitFor(() =>
      expect(latest).toMatchObject({ lat: 7, lng: 8, note: 'xy' }),
    );
  });

  it('stores no note key when the note input is cleared', async () => {
    renderField();
    await userEvent.clear(screen.getByLabelText(messages.locationNoteLabel));
    expect(JSON.stringify(latest)).toBe(JSON.stringify({ lat: 1, lng: 2 }));
  });
});

const START: LocationData = { lat: 1, lng: 2, note: 'x' };
let latest: LocationData | null = null;

function Harness({ noteMaxLength }: { noteMaxLength?: number }) {
  const [value, setValue] = useState<LocationData | null>(START);
  latest = value;
  return (
    <LocationMapField
      value={value}
      profileId={null}
      noteMaxLength={noteMaxLength}
      onChange={setValue}
    />
  );
}

function renderField(
  { noteMaxLength }: { noteMaxLength?: number } = { noteMaxLength: 140 },
) {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <Harness noteMaxLength={noteMaxLength} />
    </NextIntlClientProvider>,
  );
}
