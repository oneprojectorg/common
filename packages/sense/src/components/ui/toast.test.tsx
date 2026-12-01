// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Toaster, toast } from './toast';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    toast.close();
    root.unmount();
  });
  container.remove();
});

function getCloseButtons() {
  return [
    ...document.body.querySelectorAll<HTMLElement>('[data-slot="toast-close"]'),
  ];
}

describe('Toaster close button', () => {
  it('uses the closeLabel it is given as the accessible name', () => {
    act(() => {
      root.render(<Toaster closeLabel="Cerrar notificación" />);
    });
    act(() => {
      toast.success('Guardado');
    });

    const buttons = getCloseButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Cerrar notificación');
  });

  it('falls back to an English name without a closeLabel', () => {
    act(() => {
      root.render(<Toaster />);
    });
    act(() => {
      toast.success('Saved');
    });

    const buttons = getCloseButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Close notification');
  });
});
