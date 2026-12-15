// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DragHandle } from './DragHandle';
import { Sortable } from './Sortable';

const items = [
  { id: 'a', name: 'First' },
  { id: 'b', name: 'Second' },
];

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
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const renderList = (disabled: boolean) => {
  const onDragStart = vi.fn(() => undefined);
  act(() =>
    root.render(
      <Sortable
        items={items}
        onChange={() => {}}
        disabled={disabled}
        accessibility={{
          announcements: {
            onDragStart,
            onDragOver: () => undefined,
            onDragEnd: () => undefined,
            onDragCancel: () => undefined,
          },
        }}
      >
        {(item, { dragHandleProps }) => (
          <DragHandle {...dragHandleProps} aria-label={`Move ${item.name}`} />
        )}
      </Sortable>,
    ),
  );
  const handle = container.querySelector<HTMLButtonElement>(
    '[aria-label="Move First"]',
  );
  if (!handle) {
    throw new Error('No drag handle rendered');
  }
  return { handle, onDragStart };
};

const pressSpace = (handle: HTMLElement) =>
  act(() => {
    handle.focus();
    handle.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }),
    );
  });

const pointerDrag = (handle: HTMLElement) =>
  act(() => {
    handle.dispatchEvent(
      new MouseEvent('mousedown', {
        button: 0,
        clientX: 0,
        clientY: 0,
        bubbles: true,
      }),
    );
    document.dispatchEvent(
      new MouseEvent('mousemove', { clientX: 0, clientY: 40, bubbles: true }),
    );
  });

describe('Sortable', () => {
  it.each([
    ['keyboard', pressSpace],
    ['pointer', pointerDrag],
  ])('starts a %s drag when enabled', (_input, start) => {
    const { handle, onDragStart } = renderList(false);

    start(handle);

    expect(onDragStart).toHaveBeenCalled();
  });

  it.each([
    ['keyboard', pressSpace],
    ['pointer', pointerDrag],
  ])('starts no %s drag when disabled', (_input, start) => {
    const { handle, onDragStart } = renderList(true);

    start(handle);

    expect(onDragStart).not.toHaveBeenCalled();
    expect(handle.getAttribute('aria-disabled')).toBe('true');
    expect(handle.tabIndex).toBe(0);
  });
});
