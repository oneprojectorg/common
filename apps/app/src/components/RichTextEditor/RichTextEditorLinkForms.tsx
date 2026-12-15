'use client';

import { Button } from '@op/sense/Button';
import { Input } from '@op/sense/Input';
import type { Editor } from '@tiptap/react';
import { useId, useState } from 'react';
import { LuLink2, LuSave, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { toHttpUrl } from './toHttpUrl';

/** Link form for a portaled `Popover`: an empty address removes the link. */
export function LinkEditor({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const t = useTranslations();
  const existingHref: unknown = editor.getAttributes('link').href;
  const [url, setUrl] = useState(
    typeof existingHref === 'string' ? existingHref : '',
  );
  const [isInvalid, setIsInvalid] = useState(false);

  const applyLink = () => {
    const raw = url.trim();

    if (raw === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      onClose();
      return;
    }

    const href = toHttpUrl(raw);
    if (!href) {
      setIsInvalid(true);
      return;
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    onClose();
  };

  const removeLink = () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    onClose();
  };

  return (
    <form
      className="flex flex-col gap-2"
      // Portaled, but React events still bubble to the bubble menu's mousedown
      // preventDefault, which would keep the caret out of this input.
      onMouseDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        applyLink();
      }}
    >
      <UrlField
        editor={editor}
        url={url}
        isInvalid={isInvalid}
        onUrlChange={(next) => {
          setUrl(next);
          setIsInvalid(false);
        }}
        onClose={onClose}
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="outline" className="flex-1">
          <LuSave />
          {t('Save')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1"
          onClick={removeLink}
        >
          <LuX />
          {t('Remove')}
        </Button>
      </div>
    </form>
  );
}

/** Embed form: enter a URL and insert an Iframely link-preview node. */
export function EmbedEditor({
  editor,
  onClose,
}: {
  editor: Editor;
  onClose: () => void;
}) {
  const t = useTranslations();
  const [url, setUrl] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);

  const applyEmbed = () => {
    const raw = url.trim();

    if (raw === '') {
      onClose();
      return;
    }

    const src = toHttpUrl(raw);
    if (!src) {
      setIsInvalid(true);
      return;
    }

    editor.chain().focus().setIframely({ src }).run();
    onClose();
  };

  return (
    <form
      className="flex flex-col gap-2"
      // Stops mousedown for the same reason as LinkEditor.
      onMouseDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        applyEmbed();
      }}
    >
      <UrlField
        editor={editor}
        url={url}
        isInvalid={isInvalid}
        onUrlChange={(next) => {
          setUrl(next);
          setIsInvalid(false);
        }}
        onClose={onClose}
      />
      <Button type="submit" size="sm" variant="outline" className="w-full">
        <LuLink2 />
        {t('editor.embedLinkPreviewAction')}
      </Button>
    </form>
  );
}

function UrlField({
  editor,
  url,
  isInvalid,
  onUrlChange,
  onClose,
}: {
  editor: Editor;
  url: string;
  isInvalid: boolean;
  onUrlChange: (url: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations();
  const errorId = useId();

  return (
    <>
      <Input
        autoFocus
        type="text"
        inputMode="url"
        placeholder={t('URL')}
        aria-label={t('URL')}
        aria-invalid={isInvalid || undefined}
        aria-describedby={isInvalid ? errorId : undefined}
        value={url}
        onChange={(e) => onUrlChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') {
            return;
          }
          // Safari ends a composition before its keydown, so that Escape arrives as keyCode 229.
          if (e.nativeEvent.isComposing || e.keyCode === 229) {
            // Keeps the popover open: the Escape only closed the input method.
            e.stopPropagation();
            return;
          }
          e.preventDefault();
          onClose();
          editor.commands.focus();
        }}
        className="h-8 w-full"
      />
      <p
        id={errorId}
        aria-live="polite"
        className={isInvalid ? 'text-sm text-destructive' : 'sr-only'}
      >
        {isInvalid ? t('validUrlError') : null}
      </p>
    </>
  );
}
