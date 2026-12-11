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

import {
  RichTextEditorField,
  RichTextEditorToolbar,
} from '@/components/RichTextEditor';
import { getProposalExtensions } from '@/components/RichTextEditor/editorConfig';

import { useAboutDraft } from './AboutDraftContext';
import {
  type AboutBody,
  AboutFrame,
  AboutReadView,
} from './ProcessAdminAboutView';
import { hasViewableOverviewBody } from './hasViewableOverviewBody';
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
  const { setHasText, setFlush } = useAboutDraft() ?? {};
  useEffect(() => {
    setFlush?.(() => saveAfterPause.flush());
    return () => setFlush?.(null);
  }, [setFlush, saveAfterPause]);
  useEffect(() => () => setHasText?.(undefined), [setHasText]);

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
          setHasText?.(hasViewableOverviewBody(nextBody));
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
  const [editorSeed, setEditorSeed] = useState<AboutBody>('');
  const [savingBody, setSavingBody] = useState<JSONContent | null>(null);
  const [saveStatus, setSaveStatus] = useState<DraftSaveStatus>('idle');
  const box = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const draft = useRef<{ body: JSONContent; json: string } | null>(null);
  const baseline = useRef('');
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
    setEditorSeed(seed);
    setIsOpen(true);
  };
  // The editor closes at once and the read view shows the new text while it saves;
  // a failed save reopens the editor with that text.
  const commit = () => {
    const dirtyDraft = getDirtyDraft();
    close();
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
          returnFocus.current = false;
          setEditorSeed(dirtyDraft.body);
          setIsOpen(true);
        },
        onSettled: () => setSavingBody(null),
      },
    );
  };

  const leave = () => {
    if (getDirtyDraft() === null) {
      close();
      return false;
    }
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
      // Safari ends a composition before its keydown, so that Escape arrives as keyCode 229.
      if (
        event.key === 'Escape' &&
        !event.isComposing &&
        event.keyCode !== 229
      ) {
        event.stopPropagation();
        leave();
      }
    };
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const isSaving = saveInstance.isPending;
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
        // The toolbar's menus portal out of the box but belong to the edit.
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

  const statusLabels: Record<DraftSaveStatus, string> = {
    idle: '',
    saving: t('savingStatus'),
    saved: t('savedStatus'),
  };

  return (
    <>
      <AboutFrame
        headingId={headingId}
        outerRef={outer}
        boxRef={box}
        isBusy={savingBody !== null}
        action={
          <>
            <span aria-live="polite" className="sr-only">
              {statusLabels[saveStatus]}
            </span>
            <Button
              ref={editButton}
              data-launch="edit-b"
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
          </>
        }
        boxClassName={
          isOpen
            ? ''
            : savingBody !== null
              ? 'bg-muted/40 opacity-60'
              : 'hover:bg-muted/40 focus-within:bg-muted/40'
        }
      >
        {isOpen ? (
          <AboutEditor
            extensions={extensions}
            content={editorSeed}
            headingId={headingId}
            onChangeJSON={(nextBody) => {
              draft.current = {
                body: nextBody,
                json: JSON.stringify(nextBody),
              };
            }}
          />
        ) : (
          <AboutReadView
            body={savingBody ?? body}
            description={description}
            aboutSlot={savingBody === null ? aboutSlot : null}
          />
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
