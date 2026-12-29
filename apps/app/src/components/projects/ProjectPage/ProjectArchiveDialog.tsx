import type { ProjectWithAccess } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@op/sense/Field';
import { Textarea } from '@op/sense/Textarea';
import { type FormEvent, type RefObject, useId, useRef, useState } from 'react';
import { LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from './PendingIcon';
import { PendingStatus } from './PendingStatus';
import { ProjectUpdateAuthorSelect } from './ProjectUpdateAuthorSelect';
import { trackProjectArchiveDismissed } from './projectAnalytics';
import { getUpdateAuthors } from './projectPageSections';
import { useArchiveProject } from './useArchiveProject';
import { useProjectUpdateAuthor } from './useProjectUpdateAuthor';

/** The longest reason the dialog takes. */
const ARCHIVE_NOTE_MAX_LENGTH = 240;

/**
 * Asks why the project is archived, then archives it. The reason is posted as
 * an update, so followers get it, and the page shows it at the top.
 */
export const ProjectArchiveDialog = ({
  project,
  isOpen,
  onOpenChange,
  finalFocus,
}: {
  project: ProjectWithAccess;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Where focus goes when the dialog closes, for example the menu trigger. */
  finalFocus?: RefObject<HTMLButtonElement | null>;
}) => {
  const t = useTranslations('projects.archive');
  const tRoot = useTranslations();
  const noteId = useId();
  const hintId = useId();
  const errorId = useId();
  const authorId = useId();
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState('');
  const [isNoteMissing, setIsNoteMissing] = useState(false);
  const { archive, isPending } = useArchiveProject(project);
  const authors = getUpdateAuthors(project);
  const { author, setAuthorProfileId } = useProjectUpdateAuthor({
    projectId: project.id,
    authors,
  });

  const close = () => {
    setNote('');
    setIsNoteMissing(false);
    onOpenChange(false);
  };

  const handleDialogOpenChange = (nextIsOpen: boolean) => {
    if (isPending) {
      return;
    }

    if (nextIsOpen) {
      onOpenChange(true);
      return;
    }

    trackProjectArchiveDismissed({ projectId: project.id });
    close();
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isPending) {
      return;
    }

    const trimmedNote = note.trim();
    if (!trimmedNote) {
      setIsNoteMissing(true);
      noteRef.current?.focus();
      return;
    }

    archive({
      note: trimmedNote,
      authorProfileId: author?.id,
      onPosted: close,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        showCloseButton={false}
        finalFocus={finalFocus}
        className="sm:max-w-140"
      >
        <form
          noValidate
          onSubmit={handleFormSubmit}
          className="flex grow flex-col"
        >
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <DialogDescription>{t('dialogDescription')}</DialogDescription>
          </DialogHeader>
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tRoot('Close')}
                className="fixed end-4 top-4 z-20 opacity-70 hover:bg-transparent hover:opacity-100 sm:absolute"
              />
            }
          >
            <LuX aria-hidden />
          </DialogClose>
          {author && authors.length > 1 ? (
            <Field className="px-6 pt-8">
              <FieldLabel htmlFor={authorId}>
                {tRoot('projects.updates.authorLabel')}
              </FieldLabel>
              <ProjectUpdateAuthorSelect
                id={authorId}
                authors={authors}
                value={author.id}
                onChange={setAuthorProfileId}
              />
            </Field>
          ) : null}
          <Field className="px-6 pt-8 pb-10">
            <FieldLabel htmlFor={noteId}>{t('noteLabel')}</FieldLabel>
            <Textarea
              ref={noteRef}
              id={noteId}
              rows={3}
              maxLength={ARCHIVE_NOTE_MAX_LENGTH}
              placeholder={t('notePlaceholder')}
              value={note}
              aria-invalid={isNoteMissing || undefined}
              aria-describedby={isNoteMissing ? `${hintId} ${errorId}` : hintId}
              onChange={(event) => {
                setNote(event.target.value);
                if (event.target.value.trim()) {
                  setIsNoteMissing(false);
                }
              }}
            />
            <FieldDescription
              id={hintId}
              className="flex items-baseline justify-between gap-3"
            >
              <span>{t('noteHint')}</span>
              <span aria-live="polite" className="shrink-0 tabular-nums">
                {t('noteCount', {
                  count: note.length,
                  max: ARCHIVE_NOTE_MAX_LENGTH,
                })}
              </span>
            </FieldDescription>
            {isNoteMissing ? (
              <FieldError id={errorId}>{t('noteRequired')}</FieldError>
            ) : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              {tRoot('Cancel')}
            </DialogClose>
            <Button type="submit" aria-busy={isPending || undefined}>
              <PendingIcon isPending={isPending}>{null}</PendingIcon>
              {t('archiveAction')}
            </Button>
            <PendingStatus isPending={isPending} label={t('archivingStatus')} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
