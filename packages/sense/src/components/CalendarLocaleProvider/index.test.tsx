// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { enUS, fr } from 'react-day-picker/locale';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
});
