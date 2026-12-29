import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  StatusDot,
  type StatusDotProps,
  getStatusDotColorClasses,
} from './index';

function getDotClasses(props: Omit<StatusDotProps, 'children'>) {
  const html = renderToStaticMarkup(<StatusDot {...props}>Label</StatusDot>);
  const match = html.match(/<span class="([^"]*)" aria-hidden="true">/);
  return (match?.[1] ?? '').split(' ');
}

describe('StatusDot', () => {
  it('keeps the existing intents as solid fills', () => {
    expect(getDotClasses({ intent: 'success' })).toContain('bg-success');
    expect(getDotClasses({ intent: 'danger' })).toContain('bg-destructive');
    expect(getDotClasses({})).toEqual(
      expect.arrayContaining(['bg-muted-foreground', 'size-2']),
    );
  });

  it('fills a primary dot', () => {
    expect(getDotClasses({ intent: 'primary' })).toContain('bg-primary');
  });

  it('draws a hollow dot as a ring on the background', () => {
    const classes = getDotClasses({ intent: 'subtle', appearance: 'hollow' });
    expect(classes).toEqual(
      expect.arrayContaining([
        'bg-background',
        'ring-2',
        'ring-inset',
        'ring-input',
      ]),
    );
    expect(classes).not.toContain('bg-input');
  });

  it('lets a swatch replace the intent', () => {
    expect(getDotClasses({ intent: 'success', swatch: 'blue' })).toContain(
      'bg-blue-400',
    );
    expect(getDotClasses({ swatch: 'teal' })).toContain('bg-primary');
  });

  it('sizes the dot', () => {
    expect(getDotClasses({ size: 'lg' })).toContain('size-3.5');
  });

  it('gives a matching mark the classes of the dot color, a swatch over the intent', () => {
    expect(getStatusDotColorClasses({ intent: 'primary' })).toEqual({
      fill: 'bg-primary',
      border: 'border-primary',
      ring: 'ring-primary',
    });
    expect(
      getStatusDotColorClasses({ intent: 'primary', swatch: 'blue' }),
    ).toEqual({
      fill: 'bg-blue-400',
      border: 'border-blue-400',
      ring: 'ring-blue-400',
    });
  });
});
