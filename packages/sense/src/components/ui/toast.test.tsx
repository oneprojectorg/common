// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DirectionProvider } from './direction';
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

function showToast(ui: ReactNode, message: string) {
  act(() => {
    root.render(ui);
  });
  act(() => {
    toast(message);
  });
}

function getCloseButtons() {
  return [
    ...document.body.querySelectorAll<HTMLElement>('[data-slot="toast-close"]'),
  ];
}

describe('Toaster close button', () => {
  it('uses the closeLabel it is given as the accessible name', () => {
    showToast(<Toaster closeLabel="Cerrar" />, 'Guardado');

    const buttons = getCloseButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Cerrar');
  });

  it('falls back to an English name without a closeLabel', () => {
    showToast(<Toaster />, 'Saved');

    const buttons = getCloseButtons();
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute('aria-label')).toBe('Close');
  });
});

describe('Toaster direction', () => {
  function getViewport() {
    return document.body.querySelector<HTMLElement>(
      '[data-slot="toast-viewport"]',
    );
  }

  it('anchors the viewport to the direction context in RTL', () => {
    act(() => {
      root.render(
        <DirectionProvider direction="rtl">
          <Toaster />
        </DirectionProvider>,
      );
    });
    act(() => {
      toast('تم الحفظ');
    });

    expect(getViewport()?.getAttribute('dir')).toBe('rtl');
  });

  it('defaults the viewport to LTR without a direction context', () => {
    act(() => {
      root.render(<Toaster />);
    });
    act(() => {
      toast('Saved');
    });

    expect(getViewport()?.getAttribute('dir')).toBe('ltr');
  });
});
