'use client';

import {
  RichTextEditor,
  type RichTextEditorRef,
} from '@op/sense/RichTextEditor';
import { cn } from '@op/sense/lib/utils';
import type { Editor } from '@tiptap/react';
import { type ReactNode, forwardRef, useMemo, useRef, useState } from 'react';

import { RichTextEditorToolbar } from './RichTextEditorToolbar';
import {
  type EditorExtensionOptions,
  getProposalExtensions,
} from './editorConfig';

export interface RichTextEditorWithToolbarProps {
  content?: string;
  placeholder?: string;
  onUpdate?: (content: string) => void;
  onChange?: (content: string) => void;
  className?: string;
  editorClassName?: string;
  showToolbar?: boolean;
  toolbarPosition?: 'top' | 'bottom';
  /** Extension options (slash commands, link embeds, etc.) */
  extensionOptions?: EditorExtensionOptions;
}

/**
 * Rich text editor with formatting toolbar.
 *
 * This is a non-collaborative editor for local editing use cases.
 * For real-time collaboration, use `CollaborativeEditor` instead.
 */
export const RichTextEditorWithToolbar = forwardRef<
  RichTextEditorRef,
  RichTextEditorWithToolbarProps
>(
  (
    {
      content = '',
      placeholder,
      onUpdate,
      onChange,
      className = '',
      editorClassName = '',
      showToolbar = true,
      toolbarPosition = 'top',
      extensionOptions,
    },
    ref,
  ) => {
    const editorRef = useRef<RichTextEditorRef>(null);
    const [editor, setEditor] = useState<Editor | null>(null);

    const extensions = useMemo(
      () => getProposalExtensions(extensionOptions),
      [extensionOptions],
    );

    const handleEditorReady = (editorInstance: Editor) => {
      setEditor(editorInstance);
    };

    return (
      <RichTextEditorField className={className}>
        {showToolbar && toolbarPosition === 'top' && (
          <RichTextEditorToolbar editor={editor} />
        )}

        <RichTextEditor
          ref={ref || editorRef}
          extensions={extensions}
          content={content}
          placeholder={placeholder}
          onUpdate={onUpdate}
          onChange={onChange}
          onEditorReady={handleEditorReady}
          editorClassName={editorClassName}
        />

        {showToolbar && toolbarPosition === 'bottom' && (
          <RichTextEditorToolbar
            editor={editor}
            className="border-t border-b-0 border-input"
          />
        )}
      </RichTextEditorField>
    );
  },
);

RichTextEditorWithToolbar.displayName = 'RichTextEditorWithToolbar';

/**
 * Field container: rings via focus-within so the whole box (toolbar +
 * editable) shows the standard sense focus. The data-slot suppresses the
 * editable's own ring (see @op/sense baseEditorStyles).
 */
export function RichTextEditorField({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="rich-text-editor-field"
      className={cn(
        'transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
        className,
      )}
    >
      {children}
    </div>
  );
}
