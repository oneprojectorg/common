import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../lib/i18n/dictionaries/en.json';
import { RichTextEditorToolbar } from './RichTextEditorToolbar';

vi.mock('@/hooks/useFileUpload', () => ({
  useFileUpload: () => ({ uploadFile: vi.fn() }),
}));

const editors: Editor[] = [];

const renderToolbar = (content: string) => {
  const editor = new Editor({ extensions: [StarterKit], content });
  editors.push(editor);
  editor.commands.setTextSelection({
    from: 1,
    to: editor.state.doc.content.size - 1,
  });
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <RichTextEditorToolbar editor={editor} />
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

  it('switches a heading to another level instead of clearing it', async () => {
    const editor = renderToolbar('<h1>Grants</h1>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Heading 2' }));

    expect(editor.isActive('heading', { level: 2 })).toBe(true);
  });

  it('switches a bulleted list to a numbered one instead of clearing it', async () => {
    const editor = renderToolbar('<ul><li><p>Grants</p></li></ul>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Numbered List' }));

    expect(editor.isActive('orderedList')).toBe(true);
  });
});
