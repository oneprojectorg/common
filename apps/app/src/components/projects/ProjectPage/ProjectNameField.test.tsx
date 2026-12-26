// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '@/lib/i18n/dictionaries/en.json';

import { ProjectNameField } from './ProjectNameField';

const renderField = () => {
  const onDone = vi.fn();
  const onCancel = vi.fn();
  const onChange = vi.fn();

  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ProjectNameField
        value="Community garden"
        onChange={onChange}
        onDone={onDone}
        onCancel={onCancel}
        hasCover={false}
      />
    </NextIntlClientProvider>,
  );

  return {
    field: screen.getByRole('textbox', { name: 'Project name' }),
    onDone,
    onCancel,
    onChange,
  };
};

describe('ProjectNameField', () => {
  afterEach(cleanup);

  it('takes focus when it opens', () => {
    const { field } = renderField();

    expect(document.activeElement).toBe(field);
  });

  it('is Done on Enter', () => {
    const { field, onDone, onCancel } = renderField();

    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });

    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels on Escape', () => {
    const { field, onDone, onCancel } = renderField();

    fireEvent.keyDown(field, { key: 'Escape', keyCode: 27 });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('ignores the Enter that ends an IME composition', () => {
    const { field, onDone } = renderField();

    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13, isComposing: true });
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });

    expect(onDone).not.toHaveBeenCalled();
  });

  it('turns a pasted line break into a space', () => {
    const { field, onChange } = renderField();

    fireEvent.change(field, { target: { value: 'Two\nlines' } });

    expect(onChange).toHaveBeenCalledWith('Two lines');
  });
});
