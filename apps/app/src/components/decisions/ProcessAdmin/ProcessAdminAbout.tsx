'use client';

import { sanitizeTiptapDoc } from '@op/common/client';
import { useDebouncedCallback } from '@op/hooks';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@op/sense/AlertDialog';
import { Button } from '@op/sense/Button';
import { RichTextEditor } from '@op/sense/RichTextEditor';
import { type Extensions, type JSONContent, generateJSON } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import he from 'he';
import {
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { RichTextEditorBubbleMenu } from '@/components/RichTextEditor';
import { getProposalExtensions } from '@/components/RichTextEditor/editorConfig';

import {
  type AboutBody,
  AboutFrame,
  AboutReadView,
} from './ProcessAdminAboutView';
import { useSaveInstance } from './useSaveInstance';

const DRAFT_SAVE_DELAY_MS = 1000;
const EMPTY_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

type DraftSaveStatus = 'idle' | 'saving' | 'saved';

export function DraftAbout({
  slug,
  instanceId,
  body,
  description,
}: {
  slug: string;
  instanceId: string;
  body?: AboutBody;
  description: string | null | undefined;
}) {
  const t = useTranslations('decisions.processAdmin');
  const headingId = useId();
  const { extensions, seed } = useAboutBody(body, description);
  const [status, setStatus] = useState<DraftSaveStatus>('idle');
  const latestBody = useRef<JSONContent | null>(null);
  const saveInstance = useSaveInstance(slug);

  // Saved is only announced for the latest text, not one a newer edit is waiting behind.
  const saveAfterPause = useDebouncedCallback(
    (nextBody: JSONContent) =>
      saveInstance.mutate(
        { instanceId, overview: { body: nextBody } },
        {
          onSuccess: () => {
            if (latestBody.current === nextBody) {
              setStatus('saved');
            }
          },
          onError: () => setStatus('idle'),
        },
      ),
    DRAFT_SAVE_DELAY_MS,
  );
  // Navigating away inside the app within the pause still sends the last edit.
  useEffect(() => () => void saveAfterPause.flush(), [saveAfterPause]);

  const statusLabels: Record<DraftSaveStatus, string> = {
    idle: '',
    saving: t('savingStatus'),
    saved: t('savedStatus'),
  };

  return (
    <AboutFrame
      headingId={headingId}
      action={
        <span aria-live="polite" className="sr-only">
          {statusLabels[status]}
        </span>
      }
      boxClassName="focus-within:ring-1 focus-within:ring-input not-focus-within:hover:bg-muted/40"
    >
      <AboutEditor
        extensions={extensions}
        content={seed}
        headingId={headingId}
        onChangeJSON={(nextBody) => {
          latestBody.current = nextBody;
          setStatus('saving');
          saveAfterPause(nextBody);
        }}
      />
    </AboutFrame>
  );
}

export function LiveAbout({
  slug,
  instanceId,
  body,
  description,
  aboutSlot,
}: {
  slug: string;
  instanceId: string;
  body?: AboutBody;
  description: string | null | undefined;
  aboutSlot: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const headingId = useId();
  const { extensions, seed } = useAboutBody(body, description);
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  // The prompt says when Save changes frees up if it opened behind a running save.
  const [isPromptBehindSave, setIsPromptBehindSave] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const draft = useRef<{ body: JSONContent; json: string } | null>(null);
  const baseline = useRef('');
  const sending = useRef<string | null>(null);
  const getDirtyDraft = () =>
    draft.current !== null && draft.current.json !== baseline.current
      ? draft.current
      : null;
  const saveInstance = useSaveInstance(slug);

  const returnFocus = useRef(false);
  const close = () => {
    setIsOpen(false);
    returnFocus.current = true;
  };
  const open = () => {
    baseline.current = JSON.stringify(
      typeof seed === 'string'
        ? seed
          ? generateJSON(seed, extensions)
          : EMPTY_DOC
        : seed,
    );
    draft.current = null;
    setIsOpen(true);
  };
  // The editor stays up until the save lands, so a failed save keeps the text,
  // and text typed during the save stays open, unsaved, instead of vanishing.
  const commit = () => {
    const dirtyDraft = getDirtyDraft();
    if (dirtyDraft === null) {
      close();
      return;
    }
    sending.current = dirtyDraft.json;
    saveInstance.mutate(
      { instanceId, overview: { body: dirtyDraft.body } },
      {
        onSuccess: () => {
          if (draft.current?.json === dirtyDraft.json) {
            close();
          } else {
            baseline.current = dirtyDraft.json;
          }
        },
        onSettled: () => {
          sending.current = null;
        },
      },
    );
  };

  // While a save runs, only text that differs from what it sends asks; the save closes the editor.
  const leave = () => {
    const text = draft.current?.json ?? baseline.current;
    if (text === (sending.current ?? baseline.current)) {
      if (sending.current === null) {
        close();
      }
      return false;
    }
    setIsPromptBehindSave(sending.current !== null);
    setIsConfirming(true);
    return true;
  };

  // Focus leaving the box is not leaving the edit: the editor holds a toolbar.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const node = outer.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        leave();
      }
    };
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const isSaving = saveInstance.isPending;
  const promptStatus = !isPromptBehindSave
    ? ''
    : isSaving
      ? t('earlierSaveRunningStatus')
      : saveInstance.isError
        ? ''
        : t('earlierSaveDoneStatus');
  // Edit is disabled while a save runs, so focus returns once it can take it.
  useEffect(() => {
    if (returnFocus.current && !isOpen && !isSaving) {
      returnFocus.current = false;
      editButton.current?.focus();
    }
  }, [isOpen, isSaving]);

  useEffect(() => {
    if (!isOpen || isConfirming) {
      return;
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        // Not the whole section: beside the phase rail it stretches well below the editor.
        box.current?.contains(target) ||
        editButton.current?.contains(target) ||
        // The link and embed forms portal out of the box but belong to the edit.
        target.closest('[data-slot="popover-content"]')
      ) {
        return;
      }
      if (leave()) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [isOpen, isConfirming]);

  const readView = (
    <AboutReadView
      body={body}
      description={description}
      aboutSlot={aboutSlot}
    />
  );

  return (
    <>
      <AboutFrame
        headingId={headingId}
        outerRef={outer}
        boxRef={box}
        action={
          <Button
            ref={editButton}
            variant="link"
            size="inline"
            className="shrink-0 text-label"
            aria-describedby={headingId}
            disabled={isSaving}
            onClick={isOpen ? commit : open}
          >
            {isOpen ? null : <LuPencil className="size-3.5" aria-hidden />}
            {isOpen ? tShared('Done') : tShared('Edit')}
          </Button>
        }
        boxClassName={
          isOpen
            ? 'ring-1 ring-input'
            : 'hover:bg-muted/40 focus-within:bg-muted/40'
        }
      >
        {isOpen ? (
          <AboutEditor
            extensions={extensions}
            content={seed}
            headingId={headingId}
            onChangeJSON={(nextBody) => {
              draft.current = {
                body: nextBody,
                json: JSON.stringify(nextBody),
              };
            }}
          />
        ) : (
          readView
        )}
      </AboutFrame>
      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('keepChangesTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('keepChangesDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <span
              aria-live="polite"
              className="self-center text-label text-muted-foreground sm:me-auto"
            >
              {promptStatus}
            </span>
            <AlertDialogCancel>{t('keepEditingAction')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setIsConfirming(false);
                close();
              }}
            >
              {t('discardAction')}
            </AlertDialogAction>
            <AlertDialogAction
              disabled={isSaving}
              onClick={() => {
                setIsConfirming(false);
                commit();
              }}
            >
              {tShared('Save changes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AboutEditor({
  extensions,
  content,
  headingId,
  onChangeJSON,
}: {
  extensions: Extensions;
  content: AboutBody;
  headingId: string;
  onChangeJSON: (body: JSONContent) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [editor, setEditor] = useState<Editor | null>(null);

  return (
    <>
      <RichTextEditor
        extensions={extensions}
        content={content}
        placeholder={t('aboutPlaceholder')}
        ariaLabelledBy={headingId}
        editorClassName="min-h-40 focus-visible:ring-0"
        onChangeJSON={onChangeJSON}
        onEditorReady={setEditor}
      />
      <RichTextEditorBubbleMenu editor={editor} allowCollapsible allowImages />
    </>
  );
}

function useAboutBody(
  body: AboutBody | undefined,
  description: string | null | undefined,
) {
  const extensions = useMemo(
    () => getProposalExtensions({ slashCommands: false }),
    [],
  );
  // Sanitized so an unknown node cannot make TipTap blank the doc on load.
  const seed = useMemo<AboutBody>(() => {
    if (typeof body === 'string') {
      return body;
    }
    if (body) {
      return sanitizeTiptapDoc(body);
    }
    // With no body the reading view shows the plain description, so editing starts from it.
    return description ? getTextDoc(he.decode(description)) : '';
  }, [body, description]);

  return { extensions, seed };
}

function getTextDoc(text: string): JSONContent {
  return {
    type: 'doc',
    content: text
      .split(/\n+/)
      .filter((line) => line.trim())
      .map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line }],
      })),
  };
}
