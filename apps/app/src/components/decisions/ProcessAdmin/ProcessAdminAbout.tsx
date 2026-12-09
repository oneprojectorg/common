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
import { Header2 } from '@op/sense/Header';
import { RichTextEditor, RichTextViewer } from '@op/sense/RichTextEditor';
import { cn } from '@op/sense/lib/utils';
import { type Extensions, type JSONContent, generateJSON } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import he from 'he';
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { RichTextEditorBubbleMenu } from '@/components/RichTextEditor';
import {
  getProposalExtensions,
  getViewerExtensions,
} from '@/components/RichTextEditor/editorConfig';

import { OverviewAbout } from '../DecisionOverview';
import { AdminEmptyState } from './AdminEmptyState';
import { hasViewableOverviewBody } from './hasViewableOverviewBody';
import type { ProcessAdminStatus } from './processAdminStatus';
import { useSaveInstance } from './useSaveInstance';

const DRAFT_SAVE_DELAY_MS = 1000;
const EMPTY_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

type DraftSaveStatus = 'idle' | 'saving' | 'saved';
type AboutBody = string | JSONContent;

interface ProcessAdminAboutProps {
  slug: string;
  instanceId: string;
  status: ProcessAdminStatus;
  /** The stored body, TipTap JSON or legacy HTML. */
  body?: AboutBody;
  description: string | null | undefined;
  /** The About body, server-rendered by the page so it ships as HTML. */
  aboutSlot: ReactNode;
  /** Edits the body; without it, an empty About is left out. */
  canManage: boolean;
}

export function ProcessAdminAbout({
  slug,
  instanceId,
  status,
  body,
  description,
  aboutSlot,
  canManage,
}: ProcessAdminAboutProps) {
  // The server-rendered slot shows the body the page loaded with, so it is stale once that body changes.
  const [loadedBody] = useState(body);
  const isSlotCurrent = body === loadedBody;
  const storedBody = hasViewableOverviewBody(body) ? body : undefined;
  const shownSlot = isSlotCurrent ? aboutSlot : null;

  if (!canManage) {
    return shownSlot || storedBody || description ? (
      <ReadOnlyAbout
        body={storedBody}
        description={description}
        aboutSlot={shownSlot}
      />
    ) : null;
  }
  if (status === 'draft') {
    return (
      <DraftAbout
        slug={slug}
        instanceId={instanceId}
        body={storedBody}
        description={description}
      />
    );
  }
  if (status !== 'live') {
    return (
      <ReadOnlyAbout
        body={storedBody}
        description={description}
        aboutSlot={shownSlot}
      />
    );
  }
  return (
    <LiveAbout
      slug={slug}
      instanceId={instanceId}
      body={storedBody}
      description={description}
      aboutSlot={shownSlot}
    />
  );
}

function DraftAbout({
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

function LiveAbout({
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
  const box = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const draft = useRef<JSONContent | null>(null);
  const baseline = useRef('');
  const sending = useRef<JSONContent | null>(null);
  const getDirtyDraft = () =>
    draft.current !== null && JSON.stringify(draft.current) !== baseline.current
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
    sending.current = dirtyDraft;
    saveInstance.mutate(
      { instanceId, overview: { body: dirtyDraft } },
      {
        onSuccess: () => {
          if (draft.current === dirtyDraft) {
            close();
          } else {
            baseline.current = JSON.stringify(dirtyDraft);
          }
        },
        onSettled: () => {
          sending.current = null;
        },
      },
    );
  };

  // Escape discards. Focus leaving the box does not: the editor holds a
  // toolbar, and taking one of its buttons is not leaving.
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const node = outer.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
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

  // Text already on its way to the server is not dirty, so leaving does not ask again.
  useEffect(() => {
    if (!isOpen || isConfirming) {
      return;
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        outer.current?.contains(target) ||
        // The link and embed forms portal out of the box but belong to the edit.
        target.closest('[data-slot="popover-content"]')
      ) {
        return;
      }
      const dirtyDraft = getDirtyDraft();
      if (dirtyDraft === null) {
        close();
        return;
      }
      if (dirtyDraft === sending.current) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setIsConfirming(true);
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
              draft.current = nextBody;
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

function ReadOnlyAbout({
  body,
  description,
  aboutSlot,
}: {
  body?: AboutBody;
  description: string | null | undefined;
  aboutSlot: ReactNode;
}) {
  const headingId = useId();

  return (
    <AboutFrame headingId={headingId} action={null} boxClassName="">
      <AboutReadView
        body={body}
        description={description}
        aboutSlot={aboutSlot}
      />
    </AboutFrame>
  );
}

function AboutReadView({
  body,
  description,
  aboutSlot,
}: {
  body?: AboutBody;
  description: string | null | undefined;
  aboutSlot: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');
  const viewerExtensions = useMemo(() => getViewerExtensions(), []);

  if (aboutSlot) {
    return <OverviewAbout bodySlot={aboutSlot} />;
  }
  if (body) {
    return (
      <RichTextViewer
        extensions={viewerExtensions}
        content={typeof body === 'string' ? body : sanitizeTiptapDoc(body)}
      />
    );
  }
  if (description) {
    return <OverviewAbout fallbackText={description} />;
  }
  return (
    <AdminEmptyState
      title={t('noAboutTitle')}
      description={t('noAboutDescription')}
    />
  );
}

function AboutFrame({
  headingId,
  action,
  boxClassName,
  outerRef,
  boxRef,
  children,
}: {
  headingId: string;
  action: ReactNode;
  boxClassName: string;
  outerRef?: Ref<HTMLElement>;
  boxRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <section ref={outerRef} className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <Header2 id={headingId} className="text-label">
          {t('aboutHeading')}
        </Header2>
        {action}
      </div>
      <div
        ref={boxRef}
        className={cn(
          '-mx-3 -my-2 rounded-lg px-3 py-2 transition-colors',
          boxClassName,
        )}
      >
        {children}
      </div>
    </section>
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
