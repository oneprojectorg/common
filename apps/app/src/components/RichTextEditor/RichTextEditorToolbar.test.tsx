// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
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

const renderToolbar = (content: string, { linkEmbeds = false } = {}) => {
  const editor = new Editor({
    extensions: getProposalExtensions({
      slashCommands: false,
      linkEmbeds,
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
  vi.restoreAllMocks();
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

  it('switches a heading to another level from the headings menu', async () => {
    const editor = renderToolbar('<h1>Grants</h1>');
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Headings: Heading 1' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Heading 2' }));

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

  it('switches the alignment from the blocks menu instead of clearing it', async () => {
    const editor = renderToolbar('<p style="text-align: right">Grants</p>');
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Blocks and alignment' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Align Center' }),
    );

    expect(editor.isActive({ textAlign: 'center' })).toBe(true);
    expect(editor.isActive({ textAlign: 'right' })).toBe(false);
  });

  it('turns text into a code block or a collapsible section from the blocks menu', async () => {
    const editor = renderToolbar('<p>Grants</p>');
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Blocks and alignment' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Code block' }));
    expect(editor.isActive('codeBlock')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Code block' }));
    await user.click(screen.getByRole('button', { name: 'Collapsible' }));
    expect(editor.isActive('details')).toBe(true);
  });

  it('disables its controls when it has no editor', () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <RichTextEditorToolbar editor={null} />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole('button', { name: 'Add Link' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Headings' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('follows edits made in the editor without a parent re-render', () => {
    const editor = renderToolbar('<p>Grants</p>');
    const bold = screen.getByRole('button', { name: 'Bold' });

    expect(bold.getAttribute('aria-pressed')).toBe('false');
    act(() => {
      editor.commands.toggleBold();
    });

    expect(bold.getAttribute('aria-pressed')).toBe('true');
  });

  it('adds https to a link typed without one', async () => {
    const editor = renderToolbar('<p>Grants</p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add Link' }));
    await user.type(
      await screen.findByRole('textbox', { name: 'URL' }),
      'example.org/fund{Enter}',
    );

    expect(editor.getAttributes('link').href).toBe('https://example.org/fund');
    expect(screen.queryByRole('textbox', { name: 'URL' })).toBeNull();
  });

  it('keeps the link form and the text when the address is not a URL', async () => {
    const editor = renderToolbar('<p>Grants</p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add Link' }));
    const field = await screen.findByRole('textbox', { name: 'URL' });
    await user.type(field, 'not a url{Enter}');

    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(
      document.getElementById(field.getAttribute('aria-describedby') ?? ''),
    ).toHaveProperty('textContent', 'Enter a valid URL');
    expect(screen.getByRole('textbox', { name: 'URL' })).toBe(field);
    expect(editor.isActive('link')).toBe(false);
  });

  it('names each menu and shows the heading level and link on their buttons', async () => {
    renderToolbar('<h2><a href="https://example.org">Grants</a></h2>');
    const user = userEvent.setup();

    expect(
      screen.getByRole('button', { name: 'Headings: Heading 2' }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Edit link' }));

    expect(
      await screen.findByRole('dialog', { name: 'Edit link' }),
    ).toBeTruthy();
    const field = screen.getByRole('textbox', { name: 'URL' });
    expect(field).toHaveProperty('value', 'https://example.org');
    // ProcessAdminAbout keeps an edit open for clicks inside this slot.
    expect(field.closest('[data-slot="popover-content"]')).not.toBeNull();
  });

  it('removes a link from the link form', async () => {
    const editor = renderToolbar(
      '<p><a href="https://example.org">Grants</a></p>',
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Edit link' }));
    await user.click(await screen.findByRole('button', { name: 'Remove' }));

    expect(editor.isActive('link')).toBe(false);
    expect(screen.queryByRole('textbox', { name: 'URL' })).toBeNull();
  });

  it('keeps the link form on an Escape that closes an input method', async () => {
    renderToolbar('<p>Grants</p>');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Add Link' }));
    const field = await screen.findByRole('textbox', { name: 'URL' });
    await user.type(field, 'example');
    fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(field, { key: 'Escape', keyCode: 229 });

    expect(screen.getByRole('textbox', { name: 'URL' })).toHaveProperty(
      'value',
      'example',
    );
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'URL' })).toBeNull();
  });

  it('keeps the embed form when the address is not a URL', async () => {
    const editor = renderToolbar('<p>Grants</p>', { linkEmbeds: true });
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Blocks and alignment' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Embed Link Preview' }),
    );
    const field = await screen.findByRole('textbox', { name: 'URL' });
    await user.type(field, 'not a url{Enter}');

    expect(
      screen.getByRole('dialog', { name: 'Embed Link Preview' }),
    ).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(JSON.stringify(editor.getJSON())).not.toContain('iframely');
  });

  it('embeds an address typed without https as a full URL', async () => {
    const editor = renderToolbar('<p>Grants</p>', { linkEmbeds: true });
    const user = userEvent.setup();

    await user.click(
      screen.getByRole('button', { name: 'Blocks and alignment' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Embed Link Preview' }),
    );
    await user.type(
      await screen.findByRole('textbox', { name: 'URL' }),
      'youtube.com/watch?v=abc{Enter}',
    );

    expect(JSON.stringify(editor.getJSON())).toContain(
      '"src":"https://youtube.com/watch?v=abc"',
    );
  });
});
