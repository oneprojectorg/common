// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { ar, enUS } from 'react-day-picker/locale';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DateRangePicker } from './index';

const jan12 = new Date(2026, 0, 12);
const feb8 = new Date(2026, 1, 8);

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

describe('DateRangePicker trigger text', () => {
  it('shows a full range once', () => {
    render(<DateRangePicker locale={enUS} value={{ from: jan12, to: feb8 }} />);

    expect(container.textContent).toMatch(/Jan 12\s–\sFeb 8, 2026/);
  });

  it('marks a range that only has its start', () => {
    render(<DateRangePicker locale={enUS} value={{ from: jan12 }} />);

    expect(container.textContent).toContain('Jan 12, 2026 –');
  });

  it('shows the placeholder with no days picked', () => {
    render(<DateRangePicker locale={enUS} placeholder="Pick dates" />);

    expect(container.textContent).toContain('Pick dates');
  });

  it('treats an invalid date as missing instead of failing', () => {
    render(
      <DateRangePicker
        locale={enUS}
        value={{ from: new Date(Number.NaN), to: feb8 }}
      />,
    );

    expect(container.textContent).toContain('Feb 8, 2026');
  });

  it('uses the digits it is given', () => {
    render(
      <DateRangePicker
        locale={ar}
        numerals="arab"
        value={{ from: jan12, to: feb8 }}
      />,
    );

    expect(container.textContent).toContain('٢٠٢٦');
  });

  it('names a read-only field that has no label', () => {
    render(
      <DateRangePicker
        locale={enUS}
        readOnly
        calendarLabel="Phase dates"
        value={{ from: jan12, to: feb8 }}
      />,
    );

    expect(container.querySelector('input')?.getAttribute('aria-label')).toBe(
      'Phase dates',
    );
  });

  it('names the trigger and its dates when there is no label', () => {
    render(
      <DateRangePicker
        locale={enUS}
        calendarLabel="Phase dates"
        value={{ from: jan12, to: feb8 }}
      />,
    );

    expect(getAccessibleName(container.querySelector('button'))).toMatch(
      /^Phase dates Jan 12\s–\sFeb 8, 2026$/,
    );
  });

  it('names the trigger with the label and its dates', () => {
    render(
      <DateRangePicker
        locale={enUS}
        label="Voting"
        value={{ from: jan12, to: feb8 }}
      />,
    );

    expect(getAccessibleName(container.querySelector('button'))).toMatch(
      /^Voting Jan 12\s–\sFeb 8, 2026$/,
    );
  });
});

function getAccessibleName(element: Element | null) {
  return (element?.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');
}
