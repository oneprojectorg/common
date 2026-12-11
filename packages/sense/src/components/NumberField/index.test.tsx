// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NumberField } from './index';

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

const input = () => container.querySelector('input');

describe('NumberField', () => {
  it('keeps an aria-invalid passed without an error message, for an error shown elsewhere', () => {
    act(() =>
      root.render(
        <NumberField
          label="Max"
          value={0}
          aria-invalid
          aria-describedby="elsewhere"
        />,
      ),
    );

    expect(input()?.getAttribute('aria-invalid')).toBe('true');
    expect(input()?.getAttribute('aria-describedby')).toContain('elsewhere');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('leaves aria-invalid off when nothing is wrong', () => {
    act(() => root.render(<NumberField label="Max" value={5} />));

    expect(input()?.hasAttribute('aria-invalid')).toBe(false);
  });
});
