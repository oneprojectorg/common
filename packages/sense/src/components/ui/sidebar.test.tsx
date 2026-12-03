// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SidebarProvider, useSidebar } from './sidebar';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <SidebarProvider defaultOpen={false}>
        <SidebarState />
        <div data-testid="editor" />
      </SidebarProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('SidebarProvider keyboard shortcut', () => {
  it('toggles the sidebar on Mod-B', () => {
    pressModB(document.body);

    expect(state()).toBe('open');
  });

  it('leaves the sidebar alone when something already handled Mod-B', () => {
    const editor = container.querySelector('[data-testid="editor"]');
    if (!editor) {
      throw new Error('editor missing');
    }
    editor.addEventListener('keydown', (event) => event.preventDefault());

    pressModB(editor);

    expect(state()).toBe('closed');
  });
});

function SidebarState() {
  const { open } = useSidebar();
  return <span data-testid="state">{open ? 'open' : 'closed'}</span>;
}

function pressModB(target: Element) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'b',
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

function state() {
  return container.querySelector('[data-testid="state"]')?.textContent;
}
