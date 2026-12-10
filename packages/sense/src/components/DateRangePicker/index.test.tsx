// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { ar, enUS, hu } from 'react-day-picker/locale';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DateRangePicker, type DateRangePickerProps } from './index';

const jan12 = new Date(2026, 0, 12);
const feb8 = new Date(2026, 1, 8);
const march9 = new Date(2026, 2, 9);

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
  it('shows a full range once, with an arrow between the days', () => {
    render(<DateRangePicker locale={enUS} value={{ from: jan12, to: feb8 }} />);

    expect(container.querySelector('button')?.textContent).toBe(
      'Jan 12 – Feb 8, 2026',
    );
    expect(container.querySelector('svg[aria-hidden]')).not.toBeNull();
  });

  it('shows both years when the range crosses one', () => {
    render(
      <DateRangePicker
        locale={enUS}
        value={{ from: new Date(2026, 11, 28), to: new Date(2027, 0, 4) }}
      />,
    );

    expect(container.querySelector('button')?.textContent).toBe(
      'Dec 28, 2026 – Jan 4, 2027',
    );
  });

  it('keeps the locale order when it states the year once', () => {
    render(<DateRangePicker locale={hu} value={{ from: jan12, to: feb8 }} />);

    expect(container.querySelector('button')?.textContent).toBe(
      '2026. jan. 12. – febr. 8.',
    );
  });

  it('puts the arrow between Arabic dates', () => {
    render(
      <DateRangePicker
        locale={ar}
        numerals="arab"
        dir="rtl"
        value={{ from: jan12, to: feb8 }}
      />,
    );
    const value = container.querySelector('button span[id$="-value"]');

    expect(value?.getAttribute('dir')).toBe('rtl');
    expect(value?.querySelector('svg[aria-hidden]')).not.toBeNull();
    expect(value?.textContent).toContain('٢٠٢٦ – ');
  });

  it('shows a read-only start with no end as an open range', () => {
    render(<DateRangePicker locale={enUS} readOnly value={{ from: jan12 }} />);

    expect(container.querySelector('input')?.value).toBe('Jan 12, 2026 – …');
  });

  it('shows a one-day range as its day', () => {
    render(
      <DateRangePicker locale={enUS} value={{ from: jan12, to: jan12 }} />,
    );

    expect(container.querySelector('button')?.textContent).toBe('Jan 12, 2026');
  });

  it('asks for the end of a range that only has its start', () => {
    render(
      <DateRangePicker
        locale={enUS}
        endPlaceholder="pick an end date"
        value={{ from: jan12 }}
      />,
    );

    expect(container.textContent).toContain('Jan 12, 2026 – pick an end date');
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
      /^Phase dates Jan 12 – Feb 8, 2026$/,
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
      /^Voting Jan 12 – Feb 8, 2026$/,
    );
  });
});

function getAccessibleName(element: Element | null) {
  return (element?.getAttribute('aria-labelledby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');
}

describe('DateRangePicker selection', () => {
  it('waits for both days, orders them and closes', () => {
    const onChange = renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();
    clickDay('1/25/2026');
    expect(onChange).not.toHaveBeenCalled();
    expect(getPopup()).not.toBeNull();

    clickDay('1/20/2026');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 20),
      to: new Date(2026, 0, 25),
    });
    expect(getPopup()).toBeNull();
  });

  it('only sets the start on the first click', () => {
    const onChange = renderPicker({ defaultMonth: jan12 });

    openPicker();
    clickDay('1/20/2026');

    expect(onChange).not.toHaveBeenCalled();
    expect(getDay('1/20/2026')?.dataset.rangeEnd).not.toBe('true');
    expect(getPopup()).not.toBeNull();
  });

  it('keeps the start when it closes after one click', () => {
    const onChange = renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();
    clickDay('1/20/2026');
    closePicker();

    expect(getPopup()).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 20),
      to: undefined,
    });
  });

  it('shades the days up to the hovered day, and none on the start day', () => {
    renderPicker({ defaultMonth: jan12 });
    const isShaded = (day: string) =>
      Boolean(getDay(day)?.closest('td')?.className.includes('bg-accent'));

    openPicker();
    clickDay('1/20/2026');
    hoverDay('1/20/2026');
    expect(isShaded('1/12/2026')).toBe(false);
    expect(isShaded('1/25/2026')).toBe(false);

    hoverDay('1/25/2026');
    expect(isShaded('1/22/2026')).toBe(true);
    expect(isShaded('1/12/2026')).toBe(false);

    leaveDay('1/25/2026');
    expect(isShaded('1/22/2026')).toBe(false);
  });

  it('closes without a change when nothing is picked', () => {
    const onChange = renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();
    closePicker();

    expect(onChange).not.toHaveBeenCalled();
  });

  it('ends a saved start with a later click', () => {
    const onChange = renderPicker({ value: { from: jan12 } });

    openPicker();
    clickDay('1/20/2026');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      from: jan12,
      to: new Date(2026, 0, 20),
    });
    expect(getPopup()).toBeNull();
  });

  it('makes a saved start the end when the next click is earlier', () => {
    const onChange = renderPicker({ value: { from: feb8 } });

    openPicker();
    clickDay('2/2/2026');

    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 1, 2),
      to: feb8,
    });
  });

  it('shows the start on the trigger as soon as it is picked', () => {
    renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();
    clickDay('1/20/2026');

    expect(container.querySelector('button')?.textContent).toBe(
      'Jan 20, 2026 – pick an end date',
    );
  });

  it('starts over when the bounds now exclude the saved start', () => {
    const onChange = renderPicker({
      value: { from: jan12 },
      minDate: new Date(2026, 0, 15),
      defaultMonth: new Date(2026, 0, 15),
    });

    openPicker();
    expect(container.querySelector('button')?.textContent).toBe(
      'Pick a date range',
    );
    expect(getPopup()?.querySelector('[aria-selected="true"]')).toBeNull();
    clickDay('1/20/2026');

    expect(onChange).not.toHaveBeenCalled();
    clickDay('1/25/2026');
    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 20),
      to: new Date(2026, 0, 25),
    });
  });

  it('starts over when the latest day now excludes the saved start', () => {
    const onChange = renderPicker({
      value: { from: feb8 },
      maxDate: new Date(2026, 0, 31),
      defaultMonth: jan12,
    });

    openPicker();
    clickDay('1/20/2026');

    expect(onChange).not.toHaveBeenCalled();
  });

  it('resumes from the latest saved start when it changes while open', () => {
    const onChange = vi.fn();
    const picker = (from: Date) => (
      <DateRangePicker locale={enUS} onChange={onChange} value={{ from }} />
    );
    render(picker(jan12));

    openPicker();
    render(picker(new Date(2026, 0, 15)));
    clickDay('1/25/2026');

    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 15),
      to: new Date(2026, 0, 25),
    });
  });

  it('closes without a change after the saved value changes while open', () => {
    const onChange = vi.fn();
    const picker = (value: DateRangePickerProps['value']) => (
      <DateRangePicker locale={enUS} onChange={onChange} value={value} />
    );
    render(picker({ from: jan12 }));

    openPicker();
    render(picker({ from: jan12, to: feb8 }));
    closePicker();

    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops a picked start that the bounds exclude before the calendar closes', () => {
    const onChange = vi.fn();
    const picker = (minDate?: Date) => (
      <DateRangePicker
        locale={enUS}
        onChange={onChange}
        defaultMonth={jan12}
        minDate={minDate}
      />
    );
    render(picker());

    openPicker();
    clickDay('1/20/2026');
    render(picker(new Date(2026, 0, 22)));
    closePicker();

    expect(onChange).not.toHaveBeenCalled();
  });

  it('reopens a half-picked range and closes it without a change', () => {
    const onChange = renderPicker({ value: { from: jan12 } });

    openPicker();
    closePicker();

    expect(onChange).not.toHaveBeenCalled();
  });

  it('commits a one-day range when the same day is picked twice', () => {
    const onChange = renderPicker({ defaultMonth: jan12 });

    openPicker();
    clickDay('1/20/2026');
    clickDay('1/20/2026');

    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 20),
      to: new Date(2026, 0, 20),
    });
  });

  it('guides each step in a live region under the calendar', () => {
    renderPicker({
      defaultMonth: jan12,
      startPrompt: 'Pick a start date',
      endPrompt: 'Now pick an end date',
    });
    const guidance = () =>
      getPopup()?.querySelector('.rdp-footer')?.textContent;

    openPicker();
    expect(
      getPopup()?.querySelector('.rdp-footer')?.getAttribute('aria-live'),
    ).toBe('polite');
    expect(guidance()).toBe('Pick a start date');
    const describedBy = getPopup()?.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe(
      'Pick a start date',
    );

    clickDay('1/20/2026');
    expect(guidance()).toBe('Now pick an end date');
  });

  it('shows the picked range as guidance', () => {
    renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();

    expect(getPopup()?.querySelector('.rdp-footer')?.textContent).toMatch(
      /^Jan 12\s–\sFeb 8, 2026$/,
    );
  });

  it('reports every click in live selection', () => {
    const onChange = renderPicker({ selection: 'live', defaultMonth: jan12 });

    openPicker();
    clickDay('1/20/2026');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(getPopup()).not.toBeNull();
  });

  it('stays open in live selection once the range is complete', () => {
    const onChange = renderPicker({
      selection: 'live',
      value: { from: new Date(2026, 0, 20) },
    });

    openPicker();
    clickDay('1/25/2026');

    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 0, 20),
      to: new Date(2026, 0, 25),
    });
    expect(getPopup()).not.toBeNull();
  });
});

describe('DateRangePicker opening month', () => {
  it('opens on defaultMonth while no day is picked', () => {
    renderPicker({ defaultMonth: march9 });

    openPicker();

    expect(getDay('3/9/2026')).not.toBeNull();
  });

  it('opens on the picked range over defaultMonth', () => {
    renderPicker({ value: { from: jan12, to: feb8 }, defaultMonth: march9 });

    openPicker();

    expect(getDay('1/12/2026')).not.toBeNull();
    expect(getDay('3/9/2026')).toBeNull();
  });
});

describe('DateRangePicker focus', () => {
  it('focuses the day without scrolling the page', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    renderPicker({ value: { from: jan12, to: feb8 } });

    openPicker();

    const dayFocus = focus.mock.contexts.findIndex(
      (element) =>
        element instanceof HTMLElement && element.closest('[data-day]'),
    );
    expect(dayFocus).not.toBe(-1);
    expect(focus.mock.calls[dayFocus]).toEqual([{ preventScroll: true }]);
    focus.mockRestore();
  });

  it('focuses the start day on open and the trigger after the pick', async () => {
    renderPicker({ value: { from: jan12, to: feb8 } });
    const trigger = container.querySelector('button');
    trigger?.focus();
    openPicker();
    await vi.waitFor(() =>
      expect(document.activeElement?.parentElement?.dataset.day).toBe(
        '2026-01-12',
      ),
    );

    clickDay('1/20/2026');
    clickDay('1/25/2026');
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

describe('DateRangePicker outside labelling', () => {
  it('names the trigger with the outside label and its dates', () => {
    render(
      <>
        <span id="outside-label">Voting</span>
        <span id="outside-hint">Ends before results.</span>
        <DateRangePicker
          locale={enUS}
          aria-labelledby="outside-label"
          aria-describedby="outside-hint"
          value={{ from: jan12, to: feb8 }}
        />
      </>,
    );

    const trigger = container.querySelector('button');
    expect(getAccessibleName(trigger)).toMatch(/^Voting Jan 12 – Feb 8, 2026$/);
    expect(trigger?.getAttribute('aria-describedby')).toBe('outside-hint');
  });
});

function renderPicker(props: Partial<DateRangePickerProps>) {
  const onChange = vi.fn();
  render(<DateRangePicker locale={enUS} onChange={onChange} {...props} />);
  return onChange;
}

function openPicker() {
  const trigger = container.querySelector('button');
  act(() => trigger?.click());
}

function closePicker() {
  act(() => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
}

function getPopup() {
  return document.querySelector('[data-slot="popover-content"]');
}

function getDay(day: string) {
  return document.querySelector<HTMLButtonElement>(
    `[data-slot="popover-content"] button[data-day="${day}"]`,
  );
}

function hoverDay(day: string) {
  const button = getDay(day);
  if (!button) {
    throw new Error(`No day button for ${day}`);
  }
  act(() => {
    button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  });
}

function leaveDay(day: string) {
  const button = getDay(day);
  if (!button) {
    throw new Error(`No day button for ${day}`);
  }
  act(() => {
    button.dispatchEvent(
      new MouseEvent('mouseout', {
        bubbles: true,
        relatedTarget: document.body,
      }),
    );
  });
}

function clickDay(day: string) {
  const button = getDay(day);
  if (!button) {
    throw new Error(`No day button for ${day}`);
  }
  act(() => button.click());
}
