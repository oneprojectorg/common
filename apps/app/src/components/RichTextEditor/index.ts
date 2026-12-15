// App-specific RichTextEditor with toolbar (non-collaborative)
export {
  RichTextEditorField,
  RichTextEditorWithToolbar,
  type RichTextEditorWithToolbarProps,
} from './RichTextEditorWithToolbar';

// App-specific toolbar components
export { RichTextEditorToolbar } from './RichTextEditorToolbar';

export {
  RichTextEditorBubbleMenu,
  type RichTextEditorBubbleMenuProps,
} from './RichTextEditorBubbleMenu';

// App-specific editor extensions
export {
  getProposalExtensions,
  getViewerExtensions,
  type EditorExtensionOptions,
} from './editorConfig';
