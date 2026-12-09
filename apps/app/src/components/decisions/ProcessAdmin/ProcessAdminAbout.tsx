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
import { cn } from '@op/sense/lib/utils';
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

import {
  RichTextEditorField,
  RichTextEditorToolbar,
} from '@/components/RichTextEditor';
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
  const saveInstance = useSaveInstance(slug, { retryFailures: true });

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
  const { extensions, seed } = useAboutBody(body, description);
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [editorSeed, setEditorSeed] = useState<AboutBody>('');
  const [savingBody, setSavingBody] = useState<JSONContent | null>(null);
  const [saveStatus, setSaveStatus] = useState<DraftSaveStatus>('idle');
  const draft = useRef<{ body: JSONContent; json: string } | null>(null);
  const baseline = useRef('');
  const getDirtyDraft = () =>
    draft.current !== null && draft.current.json !== baseline.current
      ? draft.current
      : null;
  const saveInstance = useSaveInstance(slug);

  const open = () => {
    baseline.current = JSON.stringify(
      typeof seed === 'string'
        ? seed
          ? generateJSON(seed, extensions)
          : EMPTY_DOC
        : seed,
    );
    draft.current = null;
    setEditorSeed(seed);
    setIsOpen(true);
  };
  // The editor closes at once and the read view shows the new text while it saves;
  // a failed save reopens the editor with that text.
  const commit = () => {
    const dirtyDraft = getDirtyDraft();
    setIsOpen(false);
    if (dirtyDraft === null) {
      return;
    }
    setSavingBody(dirtyDraft.body);
    setSaveStatus('saving');
    saveInstance.mutate(
      { instanceId, overview: { body: dirtyDraft.body } },
      {
        onSuccess: () => setSaveStatus('saved'),
        onError: () => {
          setSaveStatus('idle');
          setEditorSeed(dirtyDraft.body);
          setIsOpen(true);
        },
        onSettled: () => setSavingBody(null),
      },
    );
  };

  const leave = () => {
    if (getDirtyDraft() === null) {
      setIsOpen(false);
      return false;
    }
    setIsConfirming(true);
    return true;
  };

  const statusLabels: Record<DraftSaveStatus, string> = {
    idle: '',
    saving: t('savingStatus'),
    saved: t('savedStatus'),
  };

  return (
    <>
      <EditableAbout
        isOpen={isOpen}
        isConfirming={isConfirming}
        isEditDisabled={saveInstance.isPending}
        isBusy={savingBody !== null}
        onOpen={open}
        onDone={commit}
        onLeave={leave}
        status={statusLabels[saveStatus]}
        extensions={extensions}
        editorSeed={editorSeed}
        onChangeJSON={(nextBody) => {
          draft.current = {
            body: nextBody,
            json: JSON.stringify(nextBody),
          };
        }}
        readView={
          <AboutReadView
            body={savingBody ?? body}
            description={description}
            aboutSlot={savingBody === null ? aboutSlot : null}
          />
        }
      />
      <AlertDialog open={isConfirming} onOpenChange={setIsConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('keepChangesTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('keepChangesDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('keepEditingAction')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setIsConfirming(false);
                setIsOpen(false);
              }}
            >
              {t('discardAction')}
            </AlertDialogAction>
            <AlertDialogAction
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

/**
 * The About as participants read it, inside a bordered field whose toolbar
 * always shows. A click on the text, a toolbar control or Edit opens the
 * editor in its place; the owner decides what saving and leaving mean.
 */
function EditableAbout({
  isOpen,
  isConfirming = false,
  isEditDisabled = false,
  isBusy = false,
  onOpen,
  onDone,
  onLeave,
  status,
  extensions,
  editorSeed,
  onChangeJSON,
  readView,
}: {
  isOpen: boolean;
  isConfirming?: boolean;
  isEditDisabled?: boolean;
  isBusy?: boolean;
  onOpen: () => void;
  onDone: () => void;
  /** Returns true when leaving is held back, so the click that tried it is stopped. */
  onLeave: () => boolean;
  status: string;
  extensions: Extensions;
  editorSeed: AboutBody;
  onChangeJSON: (body: JSONContent) => void;
  readView: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const headingId = useId();
  const [editor, setEditor] = useState<Editor | null>(null);
  const outer = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const focusEditorOnReady = useRef(false);
  const wasOpen = useRef(isOpen);
  const returnFocus = useRef(false);
  const closedByOutsideClick = useRef(false);

  const open = () => {
    if (isEditDisabled) {
      return;
    }
    focusEditorOnReady.current = true;
    onOpen();
  };

  // A click elsewhere took focus where it landed, so only other ways of closing return it to Edit.
  // Edit is disabled while a save runs, so focus returns once it can take it.
  useEffect(() => {
    if (wasOpen.current && !isOpen) {
      returnFocus.current = !closedByOutsideClick.current;
    }
    closedByOutsideClick.current = false;
    wasOpen.current = isOpen;
    if (isOpen) {
      returnFocus.current = false;
    } else if (returnFocus.current && !isEditDisabled) {
      returnFocus.current = false;
      editButton.current?.focus();
    }
  }, [isOpen, isEditDisabled]);

  // Focus leaving the box is not leaving the edit: the editor holds a toolbar.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const node = outer.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation();
        onLeave();
      }
    };
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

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
        editButton.current?.contains(target)
      ) {
        return;
      }
      if (onLeave()) {
        event.preventDefault();
        event.stopPropagation();
      } else {
        closedByOutsideClick.current = true;
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [isOpen, isConfirming]);

  return (
    <AboutFrame
      headingId={headingId}
      outerRef={outer}
      boxRef={box}
      isBusy={isBusy}
      action={
        <>
          <span aria-live="polite" className="sr-only">
            {status}
          </span>
          <Button
            ref={editButton}
            variant="link"
            size="inline"
            className="shrink-0 text-label"
            aria-describedby={headingId}
            disabled={isEditDisabled}
            onClick={isOpen ? onDone : open}
          >
            {isOpen ? null : <LuPencil className="size-3.5" aria-hidden />}
            {isOpen ? tShared('Done') : tShared('Edit')}
          </Button>
        </>
      }
    >
      <RichTextEditorField className="rounded-lg border bg-background">
        <RichTextEditorToolbar
          editor={isOpen ? editor : null}
          onInactiveClick={isEditDisabled ? undefined : open}
          align="start"
          allowCollapsible
          className="rounded-t-lg bg-muted/40 px-1 py-1"
        />
        {isOpen ? (
          <RichTextEditor
            extensions={extensions}
            content={editorSeed}
            placeholder={t('aboutPlaceholder')}
            ariaLabelledBy={headingId}
            editorClassName="min-h-40 p-3"
            onChangeJSON={onChangeJSON}
            onEditorReady={(ready) => {
              setEditor(ready);
              if (focusEditorOnReady.current) {
                focusEditorOnReady.current = false;
                ready.commands.focus('end');
              }
            }}
          />
        ) : (
          // A pointer shortcut only: keyboard and screen reader users open the editor from Edit
          // or the toolbar, since the text holds links and collapsibles a button cannot contain.
          <div
            className={cn(
              'min-h-40 cursor-text p-3 transition-colors',
              isBusy && 'bg-muted/40 opacity-60',
            )}
            onClick={(event) => {
              const isOnControl =
                event.target instanceof Element &&
                event.target.closest('a, button, summary');
              const selection = window.getSelection();
              const isSelecting = selection !== null && !selection.isCollapsed;
              if (!isOnControl && !isSelecting) {
                open();
              }
            }}
          >
            {readView}
          </div>
        )}
      </RichTextEditorField>
    </AboutFrame>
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
    <RichTextEditorField className="rounded-lg border bg-background">
      <RichTextEditorToolbar
        editor={editor}
        align="start"
        allowCollapsible
        className="rounded-t-lg bg-muted/40 px-1 py-1"
      />
      <RichTextEditor
        extensions={extensions}
        content={content}
        placeholder={t('aboutPlaceholder')}
        ariaLabelledBy={headingId}
        editorClassName="min-h-40 p-3"
        onChangeJSON={onChangeJSON}
        onEditorReady={setEditor}
      />
    </RichTextEditorField>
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
