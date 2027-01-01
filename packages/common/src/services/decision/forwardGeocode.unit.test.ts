import { cache } from '@op/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forwardGeocode } from './forwardGeocode';
import { getAddressSearch, getGeocoder } from './geocoder';

// Runs `fetch()` directly so a test sees whether a lookup went through it.
vi.mock('@op/cache', () => ({
  cache: vi.fn(
    async ({ fetch }: { fetch: () => Promise<unknown> }) => await fetch(),
  ),
}));
vi.mock('@op/logging', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const mockCache = vi.mocked(cache);

const place = {
  id: 'place-1',
  displayName: { text: 'City Hall' },
  formattedAddress: '90 W Broad St, Columbus, OH, USA',
  addressComponents: [
    { types: ['country'], shortText: 'US', longText: 'United States' },
  ],
  location: { latitude: 39.9612, longitude: -82.9988 },
  types: ['city_hall', 'point_of_interest', 'establishment'],
};

const city = {
  id: 'place-2',
  displayName: { text: 'Columbus' },
  formattedAddress: 'Columbus, OH, USA',
  location: { latitude: 39.9625, longitude: -83.0032 },
  types: ['locality', 'political'],
};

const answerWith = (places: unknown[]) =>
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ places }) }),
  );

describe('forwardGeocode', () => {
  beforeEach(() => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-key');
    answerWith([place]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    mockCache.mockClear();
  });

  it('given a lookup, then it reads and writes the cache keyed by the query', async () => {
    const result = await forwardGeocode({ query: '90 W Broad St' });

    expect(result.map((point) => point.placeId)).toEqual(['place-1']);
    expect(mockCache).toHaveBeenCalledTimes(1);
    expect(mockCache.mock.calls[0]?.[0]).toMatchObject({
      type: 'geonames',
      params: ['90%20W%20Broad%20St', undefined, undefined],
    });
  });

  it("given a voter's address, then the geocoder and the suggestions share the cache entry", async () => {
    const point = await getGeocoder()('90 W Broad St');
    const suggestions = await getAddressSearch()('90 W Broad St');

    expect(point).toMatchObject([{ lat: 39.9612, lng: -82.9988 }]);
    expect(suggestions).toEqual([
      {
        id: 'place-1',
        name: 'City Hall',
        address: '90 W Broad St, Columbus, OH, USA',
      },
    ]);
    expect(mockCache.mock.calls.map(([options]) => options.params)).toEqual([
      ['90%20W%20Broad%20St', undefined, undefined],
      ['90%20W%20Broad%20St', undefined, undefined],
    ]);
  });

  it('given only a city, then neither the geocoder nor the suggestions offer it', async () => {
    answerWith([city]);

    expect(await getGeocoder()('Columbus, Ohio')).toEqual([]);
    expect(await getAddressSearch()('Columbus, Ohio')).toEqual([]);
  });

  it('given a city ahead of a street-level place, then the geocoder takes the street-level one', async () => {
    answerWith([city, place]);

    expect(await getGeocoder()('Columbus City Hall')).toMatchObject([
      { placeId: 'place-1' },
    ]);
  });

  it('given a query holding a slash or a colon, then its key keeps the whole text', async () => {
    await forwardGeocode({ query: 'x/90 W Broad St:39.96:-82.99' });

    expect(mockCache.mock.calls[0]?.[0]).toMatchObject({
      params: [
        'x%2F90%20W%20Broad%20St%3A39.96%3A-82.99',
        undefined,
        undefined,
      ],
    });
  });
});
