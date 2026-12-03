// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { enUS } from 'react-day-picker/locale';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatePicker, DatePickerButton } from './index';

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

describe('DatePicker focus', () => {
  it('focuses the picked day when the calendar opens', async () => {
    render(<DatePicker locale={enUS} label="Start" value={june15} />);
    openWith(container.querySelector('button'));
    await expectFocusOnDay('2026-06-15');
  });
});

describe('DatePickerButton focus', () => {
  it('focuses the picked day on open and the trigger after the pick', async () => {
    const onChange = vi.fn();
    render(
      <DatePickerButton
        locale={enUS}
        label="Start"
        value={june15}
        onChange={onChange}
      />,
    );
    const trigger = container.querySelector('button');
    openWith(trigger);
    await expectFocusOnDay('2026-06-15');

    const day = document.querySelector<HTMLButtonElement>(
      '[data-slot="popover-content"] button[data-day="6/20/2026"]',
    );
    act(() => day?.click());
    expect(onChange).toHaveBeenCalledWith(new Date(2026, 5, 20));
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

function openWith(trigger: HTMLButtonElement | null) {
  trigger?.focus();
  act(() => trigger?.click());
}

async function expectFocusOnDay(day: string) {
  await vi.waitFor(() =>
    expect(document.activeElement?.parentElement?.dataset.day).toBe(day),
  );
}
