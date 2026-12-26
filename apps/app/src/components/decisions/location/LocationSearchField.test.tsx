// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../lib/i18n/dictionaries/en.json';
import { LocationSearchField } from './LocationSearchField';

interface GeoNamesResult {
  data: { items: never[] } | undefined;
  error: Error | null;
  isError: boolean;
}

const { geoNamesResult, logError } = vi.hoisted(() => {
  const current: GeoNamesResult = {
    data: undefined,
    error: null,
    isError: false,
  };
  return { geoNamesResult: { current }, logError: vi.fn() };
});

vi.mock('@op/api/client', () => ({
  trpc: {
    taxonomy: {
      getGeoNames: {
        useQuery: () => ({ ...geoNamesResult.current, isFetching: false }),
      },
    },
  },
}));

vi.mock('@op/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/hooks')>()),
  useDebounce: (value: string) => [value],
}));

vi.mock('@op/logging/client', () => ({ logger: { error: logError } }));

afterEach(() => {
  cleanup();
  logError.mockClear();
});

describe('LocationSearchField', () => {
  it('shows that the search failed and logs the error', async () => {
    const error = new Error('GOOGLE_MAPS_API_KEY missing');
    geoNamesResult.current = { data: undefined, error, isError: true };
    renderField();

    await userEvent.type(screen.getByRole('combobox'), 'London');

    const status = await screen.findByText(
      en.decisions.proposals.locationSearchError,
    );
    expect(status.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByText(en['No results'])).toBeNull();
    expect(logError).toHaveBeenCalledWith('Place search failed', { error });
  });

  it('shows "No results" when the search finds nothing', async () => {
    geoNamesResult.current = {
      data: { items: [] },
      error: null,
      isError: false,
    };
    renderField();

    await userEvent.type(screen.getByRole('combobox'), 'London');

    expect(await screen.findByText(en['No results'])).toBeTruthy();
    expect(
      screen.queryByText(en.decisions.proposals.locationSearchError),
    ).toBeNull();
    expect(logError).not.toHaveBeenCalled();
  });
});

function renderField() {
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <LocationSearchField onSelect={vi.fn()} />
    </NextIntlClientProvider>,
  );
}
