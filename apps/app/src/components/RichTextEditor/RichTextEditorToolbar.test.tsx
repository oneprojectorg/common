// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { RichTextEditorToolbar } from './RichTextEditorToolbar';
import { getProposalExtensions } from './editorConfig';

vi.mock('@/hooks/useFileUpload', () => ({
  useFileUpload: () => ({ uploadFile: vi.fn() }),
}));

const editors: Editor[] = [];

const renderToolbar = (content: string) => {
  const editor = new Editor({
    extensions: getProposalExtensions({
      slashCommands: false,
      linkEmbeds: false,
    }),
    content,
  });
  editors.push(editor);
  editor.commands.setTextSelection({
    from: 1,
    to: editor.state.doc.content.size - 1,
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RichTextEditorToolbar editor={editor} allowCollapsible />
    </NextIntlClientProvider>,
  );
  return editor;
};

afterEach(() => {
  cleanup();
  editors.splice(0).forEach((editor) => editor.destroy());
});

describe('RichTextEditorToolbar', () => {
  it('adds italic to bold text instead of turning bold off', async () => {
    const editor = renderToolbar('<p><strong>Grants</strong></p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Italic' }));

    expect(editor.isActive('bold')).toBe(true);
    expect(editor.isActive('italic')).toBe(true);
  });

  it('turns off a mark whose button is already pressed', async () => {
    const editor = renderToolbar('<p><strong>Grants</strong></p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Bold' }));

    expect(editor.isActive('bold')).toBe(false);
  });

  it('switches a heading to another level instead of clearing it', async () => {
    const editor = renderToolbar('<h1>Grants</h1>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Heading 2' }));

    expect(editor.isActive('heading', { level: 2 })).toBe(true);
    expect(editor.isActive('heading', { level: 1 })).toBe(false);
  });

  it('switches a bulleted list to a numbered one instead of clearing it', async () => {
    const editor = renderToolbar('<ul><li><p>Grants</p></li></ul>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Numbered List' }));

    expect(editor.isActive('orderedList')).toBe(true);
    expect(editor.isActive('bulletList')).toBe(false);
  });

  it('switches the alignment instead of clearing it', async () => {
    const editor = renderToolbar('<p style="text-align: right">Grants</p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Align Center' }));

    expect(editor.isActive({ textAlign: 'center' })).toBe(true);
    expect(editor.isActive({ textAlign: 'right' })).toBe(false);
  });

  it('wraps the text in a collapsible section', async () => {
    const editor = renderToolbar('<p>Grants</p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Collapsible' }));

    expect(editor.isActive('details')).toBe(true);
  });

  it('follows edits made in the editor without a parent re-render', () => {
    const editor = renderToolbar('<p>Grants</p>');

    expect(
      screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
    ).toBe(true);
    act(() => {
      editor.commands.insertContent(' for all');
    });

    expect(
      screen.getByRole('button', { name: 'Undo' }).hasAttribute('disabled'),
    ).toBe(false);
  });
});
