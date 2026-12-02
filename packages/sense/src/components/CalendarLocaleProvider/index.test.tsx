// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { ar, enUS, fr } from 'react-day-picker/locale';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatePickerButton } from '../DatePicker';
import { CalendarLocaleProvider } from './index';

const june15 = new Date(2026, 5, 15);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllEnvs();
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

describe('CalendarLocaleProvider', () => {
  it('fails a picker that has neither a provider nor a locale prop', () => {
    expect(() => render(<DatePickerButton value={june15} />)).toThrow(
      /CalendarLocaleProvider/,
    );
  });

  it('accepts a locale prop without a provider', () => {
    render(<DatePickerButton value={june15} locale={fr} />);

    expect(container.textContent).toContain('15 juin 2026');
  });

  it("formats with the provider's locale", () => {
    render(
      <CalendarLocaleProvider locale={fr}>
        <DatePickerButton value={june15} />
      </CalendarLocaleProvider>,
    );

    expect(container.textContent).toContain('15 juin 2026');
  });

  it('lets a locale prop win over the provider', () => {
    render(
      <CalendarLocaleProvider locale={fr}>
        <DatePickerButton value={june15} locale={enUS} />
      </CalendarLocaleProvider>,
    );

    expect(container.textContent).toContain('June 15, 2026');
  });

  it('falls back to English in production instead of failing', () => {
    vi.stubEnv('NODE_ENV', 'production');

    render(<DatePickerButton value={june15} />);

    expect(container.textContent).toContain('June 15, 2026');
  });

  it('formats in English under a provider with no locale', () => {
    render(
      <CalendarLocaleProvider>
        <DatePickerButton value={june15} />
      </CalendarLocaleProvider>,
    );

    expect(container.textContent).toContain('June 15, 2026');
  });

  it("uses the provider's digits unless a prop overrides them", () => {
    render(
      <CalendarLocaleProvider locale={ar} numerals="arab">
        <DatePickerButton value={june15} />
        <DatePickerButton value={june15} numerals="latn" />
      </CalendarLocaleProvider>,
    );

    const [providerDigits, propDigits] = Array.from(
      container.querySelectorAll('button'),
      (button) => button.textContent ?? '',
    );
    expect(providerDigits).toContain('٢٠٢٦');
    expect(propDigits).toContain('2026');
  });
});
