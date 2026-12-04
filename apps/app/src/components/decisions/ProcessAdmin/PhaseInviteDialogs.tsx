'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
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
import { Skeleton } from '@op/sense/Skeleton';
import { cn } from '@op/sense/lib/utils';
import {
  type ReactNode,
  type RefObject,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';
import { LuUsers } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PersonOrEmailPicker } from './ProcessAdminsPanel';
import {
  type PhaseInviteesState,
  isNoAccountError,
  usePhaseInviteeCounts,
} from './usePhaseInvitees';

interface CopySource {
  /** The source phase's row id. */
  id: string;
  name: string;
}

interface CopySourcesProps {
  sources: CopySource[];
  isCopying: boolean;
  onCopy: (source: CopySource) => void;
}

interface InvitePickerProps {
  takenEmails: Set<string>;
  onInvite: PhaseInviteesState['invite'];
}

/** What became of the last pick. `name` is the picked person's name, or the typed address. */
interface InviteOutcome {
  kind: 'added' | 'noAccount' | 'failed';
  name: string;
}

/**
 * How a button looks when it is disabled but can still hold focus. The sense button mutes only a
 * natively disabled one, so without this its hover and press styles still answer the pointer.
 */
export const FOCUSABLE_DISABLED_CLASS =
  'aria-disabled:pointer-events-none aria-disabled:opacity-50';

export function PhaseInviteDialog({
  open,
  onOpenChange,
  title,
  ...picker
}: InvitePickerProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t('phaseInviteDialogDescription')}
          </DialogDescription>
        </DialogHeader>
        <InvitePicker inputRef={inputRef} isDialogOpen={open} {...picker} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {tShared('Done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PhaseCopyInviteesDialog({
  open,
  onOpenChange,
  ...copySources
}: CopySourcesProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('phaseCopyInviteesAction')}</DialogTitle>
          <DialogDescription>
            {t('phaseCopyInviteesDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 pt-2 pb-6">
          <APIErrorBoundary
            fallbacks={{
              default: () => (
                <p className="text-muted-foreground">
                  {t('inviteesLoadError')}
                </p>
              ),
            }}
          >
            <Suspense
              fallback={
                <div className="flex flex-col gap-2" aria-hidden>
                  {copySources.sources.map((source) => (
                    <Skeleton key={source.id} className="h-16 w-full" />
                  ))}
                </div>
              }
            >
              <CopySourceListSuspense {...copySources} />
            </Suspense>
          </APIErrorBoundary>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Lives inside the dialog's content, so closing the dialog clears the status of the last pick. */
function InvitePicker({
  inputRef,
  isDialogOpen,
  takenEmails,
  onInvite,
}: InvitePickerProps & {
  inputRef: RefObject<HTMLInputElement | null>;
  isDialogOpen: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  // False from the moment the dialog closes, also while its content is still mounted to animate out:
  // an add that settles after that is reported by a toast, not here.
  const isStatusShown = useRef(isDialogOpen);
  useEffect(() => {
    isStatusShown.current = isDialogOpen;
    return () => {
      isStatusShown.current = false;
    };
  }, [isDialogOpen]);
  const [adding, setAdding] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<InviteOutcome | null>(null);
  const addingName = adding.at(-1);

  let status: ReactNode = null;
  if (addingName !== undefined) {
    status = t.rich('inviteeAddingStatus', { name: addingName, bdi });
  } else if (outcome) {
    status = t.rich(OUTCOME_MESSAGE[outcome.kind], {
      name: outcome.name,
      bdi,
    });
  }

  return (
    <div className="flex flex-col gap-2 px-6 py-4">
      <PersonOrEmailPicker
        inputRef={inputRef}
        takenEmails={takenEmails}
        onPick={(option) => {
          const name =
            option.kind === 'person' ? option.result.name : option.email;
          const settle = (settled: InviteOutcome) => {
            if (isStatusShown.current) {
              setOutcome(settled);
            }
            setAdding((current) => {
              const index = current.indexOf(name);
              return current.filter((_, position) => position !== index);
            });
          };
          setAdding((current) => [...current, name]);
          onInvite({
            email: option.email,
            name,
            isStatusShown: () => isStatusShown.current,
          }).then(
            (invitee) =>
              settle({ kind: 'added', name: invitee.name || invitee.email }),
            (error: unknown) =>
              settle({
                kind: isNoAccountError(error) ? 'noAccount' : 'failed',
                name,
              }),
          );
        }}
      />
      <p
        aria-live="polite"
        className={cn(
          'text-sm',
          addingName === undefined && outcome && outcome.kind !== 'added'
            ? 'text-destructive'
            : 'text-muted-foreground',
        )}
      >
        {status}
      </p>
    </div>
  );
}

function CopySourceListSuspense({
  sources,
  isCopying,
  onCopy,
}: CopySourcesProps) {
  const t = useTranslations('decisions.processAdmin');
  const counts = usePhaseInviteeCounts(sources.map((source) => source.id));

  return (
    <ul className="flex flex-col gap-2">
      {sources.map((source, index) => {
        const count = counts[index] ?? 0;
        return (
          <li key={source.id}>
            <Button
              variant="outline"
              className={cn(
                'h-auto w-full justify-start gap-3 p-3 text-start',
                FOCUSABLE_DISABLED_CLASS,
              )}
              disabled={count === 0 || isCopying}
              // A phase with nobody on its list has nothing to copy, so only it is natively disabled:
              // a copy in flight must find focus still on its button, inside the dialog.
              focusableWhenDisabled={count > 0}
              onClick={() => onCopy(source)}
            >
              <LuUsers className="size-4 shrink-0" aria-hidden />
              <span className="flex min-w-0 flex-col">
                <span
                  dir="auto"
                  className="truncate font-strong ltr:text-left rtl:text-right"
                >
                  {source.name}
                </span>
                <span className="font-normal text-muted-foreground">
                  {t('phaseInviteeCount', { count })}
                </span>
              </span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

const OUTCOME_MESSAGE = {
  added: 'inviteeAddedStatus',
  noAccount: 'inviteeNoAccountError',
  failed: 'inviteeAddError',
} as const satisfies Record<InviteOutcome['kind'], string>;

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
