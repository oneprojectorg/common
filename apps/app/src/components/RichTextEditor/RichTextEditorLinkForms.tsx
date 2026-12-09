'use client';

import { Button } from '@op/sense/Button';
import { Input } from '@op/sense/Input';
import type { Editor } from '@tiptap/react';
import { useState } from 'react';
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
      // The popover is portaled, but React synthetic events still bubble through
      // the React tree to the toolbar's `onMouseDown` preventDefault — which would
      // cancel text selection/caret placement in this input. Stop it here.
      onMouseDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        applyLink();
      }}
    >
      <Input
        autoFocus
        type="text"
        inputMode="url"
        placeholder={t('URL')}
        aria-label={t('URL')}
        aria-invalid={isInvalid || undefined}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setIsInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
            editor.commands.focus();
          }
        }}
        className="h-8 w-full"
      />
      {isInvalid && (
        <p className="text-sm text-destructive">{t('validUrlError')}</p>
      )}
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
      // Portaled, but synthetic mousedown still bubbles to the toolbar's
      // preventDefault (see LinkEditor) — stop it so the input is selectable.
      onMouseDown={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault();
        applyEmbed();
      }}
    >
      <Input
        autoFocus
        type="text"
        inputMode="url"
        placeholder={t('URL')}
        aria-label={t('URL')}
        aria-invalid={isInvalid || undefined}
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setIsInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
            editor.commands.focus();
          }
        }}
        className="h-8 w-full"
      />
      {isInvalid && (
        <p className="text-sm text-destructive">{t('validUrlError')}</p>
      )}
      <Button type="submit" size="sm" variant="outline" className="w-full">
        <LuLink2 />
        {t('editor.embedLinkPreviewAction')}
      </Button>
    </form>
  );
}
