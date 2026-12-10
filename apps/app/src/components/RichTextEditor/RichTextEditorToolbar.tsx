'use client';

import { useFileUpload } from '@/hooks/useFileUpload';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { Separator } from '@op/sense/Separator';
import { ToggleGroup, ToggleGroupItem } from '@op/sense/ToggleGroup';
import { cn } from '@op/sense/lib/utils';
import { type Editor, useEditorState } from '@tiptap/react';
import type { ReactNode } from 'react';
import { useCallback, useRef, useState } from 'react';
import type { IconType } from 'react-icons';
import {
  LuAlignCenter,
  LuAlignLeft,
  LuAlignRight,
  LuBold,
  LuChevronDown,
  LuChevronRight,
  LuCode,
  LuHeading,
  LuHeading1,
  LuHeading2,
  LuHeading3,
  LuHeading4,
  LuImage,
  LuItalic,
  LuLink,
  LuLink2,
  LuList,
  LuListOrdered,
  LuMinus,
  LuQuote,
  LuStrikethrough,
  LuUnderline,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { EmbedEditor, LinkEditor } from './RichTextEditorLinkForms';

/** One toggle in a toolbar group: what it shows and the command it runs. */
interface ToolbarOption {
  value: string;
  label: string;
  Icon: IconType;
  run: () => void;
}

export interface RichTextEditorToolbarProps {
  editor: Editor | null;
  className?: string;
  /** Where the controls sit in the strip; centred by default. */
  align?: 'center' | 'start';
  /** Offer a collapsible section; only for editors that load the details extension. */
  allowCollapsible?: boolean;
}

const HEADING_LEVELS: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
const HEADING_ICONS = [LuHeading1, LuHeading2, LuHeading3, LuHeading4];

export function RichTextEditorToolbar({
  editor,
  className = '',
  align = 'center',
  allowCollapsible = false,
}: RichTextEditorToolbarProps) {
  const t = useTranslations();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isEmbedding, setIsEmbedding] = useState(false);

  // File upload setup for images only
  const { uploadFile } = useFileUpload({
    acceptedTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    maxFiles: 10,
    maxSizePerFile: 25 * 1024 * 1024, // 25MB
  });
  // Re-renders on every editor transaction, so pressed states follow typing and the cursor.
  useEditorState({
    editor,
    selector: ({ editor: current }) => current?.state ?? null,
    equalityFn: (previous, next) => previous === next,
  });

  const handleImageUpload = useCallback(async () => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (!files || files.length === 0 || !editor) return;

      const file = files[0];
      if (!file) return;

      try {
        const uploadResult = await uploadFile(file);
        // Insert the uploaded image into the editor
        editor.chain().focus().setImage({ src: uploadResult.url }).run();
      } catch (error) {
        logger.error('Failed to upload image', {
          error,
          context: 'RichTextEditorToolbar.uploadImage',
        });
      }

      // Clear the input
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    [editor, uploadFile],
  );

  const noEditor = !editor;

  const headingOptions: ToolbarOption[] = HEADING_LEVELS.map((level) => ({
    value: String(level),
    label: t('editor.headingLevelAction', { level }),
    Icon: HEADING_ICONS[level - 1] ?? LuHeading,
    run: () => editor?.chain().focus().toggleHeading({ level }).run(),
  }));
  const activeHeadings = headingOptions
    .filter((h) => editor?.isActive('heading', { level: Number(h.value) }))
    .map((h) => h.value);

  const markOptions: ToolbarOption[] = [
    {
      value: 'bold',
      label: t('editor.boldAction'),
      Icon: LuBold,
      run: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      value: 'italic',
      label: t('editor.italicAction'),
      Icon: LuItalic,
      run: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      value: 'underline',
      label: t('editor.underlineAction'),
      Icon: LuUnderline,
      run: () => editor?.chain().focus().toggleUnderline().run(),
    },
    {
      value: 'strike',
      label: t('editor.strikethroughAction'),
      Icon: LuStrikethrough,
      run: () => editor?.chain().focus().toggleStrike().run(),
    },
  ];
  const activeMarks = markOptions
    .filter((m) => editor?.isActive(m.value))
    .map((m) => m.value);

  const listOptions: ToolbarOption[] = [
    {
      value: 'bulletList',
      label: t('editor.bulletListAction'),
      Icon: LuList,
      run: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      value: 'orderedList',
      label: t('editor.numberedListAction'),
      Icon: LuListOrdered,
      run: () => editor?.chain().focus().toggleOrderedList().run(),
    },
  ];
  const activeLists = listOptions
    .filter((l) => editor?.isActive(l.value))
    .map((l) => l.value);

  const blockOptions: ToolbarOption[] = [
    {
      value: 'blockquote',
      label: t('editor.blockquoteAction'),
      Icon: LuQuote,
      run: () => editor?.chain().focus().toggleBlockquote().run(),
    },
    {
      value: 'codeBlock',
      label: t('editor.codeBlockAction'),
      Icon: LuCode,
      run: () => editor?.chain().focus().toggleCodeBlock().run(),
    },
    ...(allowCollapsible
      ? [
          {
            value: 'details',
            label: t('editor.collapsibleAction'),
            Icon: LuChevronRight,
            run: () =>
              editor?.isActive('details')
                ? editor.chain().focus().unsetDetails().run()
                : editor?.chain().focus().setDetails().run(),
          },
        ]
      : []),
  ];
  const activeBlocks = blockOptions
    .filter((b) => editor?.isActive(b.value))
    .map((b) => b.value);

  const alignOptions: ToolbarOption[] = [
    {
      value: 'left',
      label: t('editor.alignLeftAction'),
      Icon: LuAlignLeft,
      run: () => editor?.chain().focus().setTextAlign('left').run(),
    },
    {
      value: 'center',
      label: t('editor.alignCenterAction'),
      Icon: LuAlignCenter,
      run: () => editor?.chain().focus().setTextAlign('center').run(),
    },
    {
      value: 'right',
      label: t('editor.alignRightAction'),
      Icon: LuAlignRight,
      run: () => editor?.chain().focus().setTextAlign('right').run(),
    },
  ];
  const activeAligns = alignOptions
    .filter((a) => editor?.isActive({ textAlign: a.value }))
    .map((a) => a.value);

  const isInLink = editor?.isActive('link') ?? false;
  const ActiveHeadingIcon =
    HEADING_ICONS[Number(activeHeadings[0] ?? 0) - 1] ?? LuHeading;

  return (
    <div className={cn('border-b px-6 py-2', className)}>
      <div
        role="toolbar"
        aria-label={t('editor.toolbarLabel')}
        aria-orientation="horizontal"
        // overflow-x-auto also clips overflow-y (cutting off each control's
        // focus ring); p-1 + scroll-p-1 give the ring-3 room to paint.
        className={cn(
          'scrollbar-hide flex min-w-0 scroll-p-1 items-center gap-1 overflow-x-auto p-1',
          align === 'center' && 'mx-auto max-w-fit',
        )}
      >
        <OptionGroup
          label={t('editor.textFormattingGroupLabel')}
          options={markOptions}
          active={activeMarks}
          disabled={noEditor}
        />

        <Divider />

        <ToolbarMenu
          label={
            activeHeadings[0]
              ? t('editor.headingsMenuActiveLabel', {
                  level: Number(activeHeadings[0]),
                })
              : t('editor.headingsGroupLabel')
          }
          popupLabel={t('editor.headingsGroupLabel')}
          disabled={noEditor}
          trigger={<ActiveHeadingIcon className="size-4" aria-hidden />}
        >
          <OptionGroup
            label={t('editor.headingsGroupLabel')}
            options={headingOptions}
            active={activeHeadings}
            disabled={noEditor}
          />
        </ToolbarMenu>

        <OptionGroup
          label={t('editor.listsGroupLabel')}
          options={listOptions}
          active={activeLists}
          disabled={noEditor}
        />

        <Divider />

        <ToolbarMenu
          label={t('editor.blocksMenuLabel')}
          popupLabel={
            isEmbedding
              ? t('editor.embedLinkPreviewAction')
              : t('editor.blocksMenuLabel')
          }
          disabled={noEditor}
          onOpenChange={(open) => {
            if (!open) {
              setIsEmbedding(false);
            }
          }}
          trigger={<LuQuote className="size-4" aria-hidden />}
        >
          {(close) =>
            isEmbedding && editor ? (
              <EmbedEditor
                editor={editor}
                onClose={() => {
                  setIsEmbedding(false);
                  close();
                }}
              />
            ) : (
              <div className="flex flex-col gap-3">
                <MenuField label={t('editor.blocksGroupLabel')}>
                  <div className="flex items-center gap-1">
                    <OptionGroup
                      label={t('editor.blocksGroupLabel')}
                      options={blockOptions}
                      active={activeBlocks}
                      disabled={noEditor}
                    />
                    <ActionButton
                      onClick={() => {
                        editor?.chain().focus().setHorizontalRule().run();
                        close();
                      }}
                      noEditor={noEditor}
                      label={t('editor.addHorizontalRuleAction')}
                    >
                      <LuMinus className="size-4" />
                    </ActionButton>
                    <ActionButton
                      onClick={() => setIsEmbedding(true)}
                      noEditor={noEditor}
                      label={t('editor.embedLinkPreviewAction')}
                    >
                      <LuLink2 className="size-4" />
                    </ActionButton>
                  </div>
                </MenuField>
                <MenuField label={t('editor.textAlignmentGroupLabel')}>
                  <OptionGroup
                    label={t('editor.textAlignmentGroupLabel')}
                    options={alignOptions}
                    active={activeAligns}
                    disabled={noEditor}
                  />
                </MenuField>
              </div>
            )
          }
        </ToolbarMenu>

        <ToolbarMenu
          label={
            isInLink ? t('editor.editLinkAction') : t('editor.addLinkAction')
          }
          disabled={noEditor}
          hasChevron={false}
          isPressed={isInLink}
          trigger={<LuLink className="size-4" aria-hidden />}
        >
          {(close) =>
            editor ? <LinkEditor editor={editor} onClose={close} /> : null
          }
        </ToolbarMenu>

        <ActionButton
          onClick={handleImageUpload}
          noEditor={noEditor}
          label={t('editor.addImageAction')}
        >
          <LuImage className="size-4" />
        </ActionButton>
      </div>

      {/* Hidden file input for image upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
    </div>
  );
}

// Toolbar action (no pressed state): rule, embed, image.
function ActionButton({
  onClick,
  label,
  noEditor,
  children,
}: {
  onClick: () => void;
  label: string;
  noEditor: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={onClick}
      disabled={noEditor}
      aria-label={label}
      title={label}
      className="shrink-0"
    >
      {children}
    </Button>
  );
}

/** A multi-toggle group: exactly one item flips per press, so it runs that item's command. */
function OptionGroup({
  label,
  options,
  active,
  disabled,
}: {
  label: string;
  options: ToolbarOption[];
  active: string[];
  disabled: boolean;
}) {
  return (
    <ToggleGroup
      multiple
      size="icon-sm"
      spacing={1}
      disabled={disabled}
      aria-label={label}
      value={active}
      onValueChange={(next: string[]) =>
        options
          .find((o) => next.includes(o.value) !== active.includes(o.value))
          ?.run()
      }
    >
      {options.map(({ value, label: name, Icon }) => (
        <ToggleGroupItem
          key={value}
          value={value}
          aria-label={name}
          title={name}
        >
          <Icon className="size-4" aria-hidden />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** A toolbar button that opens a popover; `children` may take a `close` callback. */
function ToolbarMenu({
  label,
  popupLabel = label,
  disabled,
  trigger,
  isPressed = false,
  hasChevron = true,
  onOpenChange,
  children,
}: {
  label: string;
  popupLabel?: string;
  disabled: boolean;
  trigger: ReactNode;
  isPressed?: boolean;
  hasChevron?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [isOpen, setIsOpen] = useState(false);
  const setOpen = (open: boolean) => {
    setIsOpen(open);
    onOpenChange?.(open);
  };

  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size={hasChevron ? 'sm' : 'icon-sm'}
            disabled={disabled}
            aria-label={label}
            title={label}
            className={cn(
              'shrink-0',
              hasChevron && 'gap-1 px-2',
              isPressed && 'bg-muted',
            )}
          />
        }
      >
        {trigger}
        {hasChevron ? (
          <LuChevronDown className="size-3 opacity-60" aria-hidden />
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={popupLabel}
        className="w-auto p-3"
      >
        {typeof children === 'function'
          ? children(() => setOpen(false))
          : children}
      </PopoverContent>
    </Popover>
  );
}

function MenuField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {/* The group inside carries the same label as its accessible name. */}
      <p aria-hidden className="text-sm text-muted-foreground">
        {label}
      </p>
      {children}
    </div>
  );
}

function Divider() {
  return <Separator orientation="vertical" className="mx-1 h-6 shrink-0" />;
}
