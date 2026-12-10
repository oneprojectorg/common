'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import { EntityType } from '@op/api/encoders';
import type { ProfileSearchResult } from '@op/api/encoders';
import { PHASE_INVITEE_ADDS_PER_MINUTE } from '@op/common/client';
import { useDebounce } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
} from '@op/sense/Combobox';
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
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, Suspense, useId, useMemo, useState } from 'react';
import { LuMail, LuUsers } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProfileAvatar } from '@/components/ProfileAvatar';

import { isValidEmail } from '../emailUtils';
import type { AdminPhaseKind } from './adminPhaseKind';
import {
  type PhaseInviteesState,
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

interface InviteFormProps {
  kind: AdminPhaseKind;
  isDraft: boolean;
  takenEmails: Set<string>;
  onInvite: PhaseInviteesState['invite'];
}

/** `value` is the lowercased email. */
type InviteOption =
  | {
      value: string;
      kind: 'person';
      email: string;
      name: string;
      result: ProfileSearchResult;
    }
  | { value: string; kind: 'email'; email: string; name: string };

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
  ...form
}: InviteFormProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
}) {
  const t = useTranslations('decisions.processAdmin');
  const [isSubmitting, setSubmitting] = useState(false);

  return (
    <Dialog
      open={open}
      // The people being added stay in view until the server has answered for each of them.
      onOpenChange={(next) => (next || !isSubmitting) && onOpenChange(next)}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            {t(
              form.isDraft
                ? 'phaseInviteDescriptionDraft'
                : 'phaseInviteDescription',
            )}
          </DialogDescription>
        </DialogHeader>
        <InviteForm
          {...form}
          isSubmitting={isSubmitting}
          onSubmitting={setSubmitting}
          onDone={() => onOpenChange(false)}
        />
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
        <div className="p-6">
          <APIErrorBoundary
            fallbacks={{
              default: () => (
                <p role="alert" className="text-muted-foreground">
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

/** Lives inside the dialog's content, so closing the dialog clears the people picked. */
function InviteForm({
  kind,
  isDraft,
  takenEmails,
  onInvite,
  isSubmitting,
  onSubmitting,
  onDone,
}: InviteFormProps & {
  isSubmitting: boolean;
  onSubmitting: (isSubmitting: boolean) => void;
  onDone: () => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tDecisions = useTranslations('decisions');
  const tShared = useTranslations();
  const hintId = useId();
  const [picked, setPicked] = useState<InviteOption[]>([]);
  const [failedCount, setFailedCount] = useState(0);
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const [debouncedQuery] = useDebounce(typed, 200);
  const isSearching = debouncedQuery.length >= 2;
  const isAwaitingResults = debouncedQuery !== typed;

  const {
    data: searchResults,
    isFetching,
    isError,
  } = trpc.profile.search.useQuery(
    { q: debouncedQuery, types: [EntityType.INDIVIDUAL] },
    { enabled: isSearching, staleTime: 30_000 },
  );

  const unavailable = useMemo(
    () => new Set([...takenEmails, ...picked.map((option) => option.value)]),
    [takenEmails, picked],
  );
  const currentResults =
    isSearching && !isAwaitingResults ? searchResults : undefined;
  // The server refuses more adds than this in a minute.
  const isFull = picked.length >= PHASE_INVITEE_ADDS_PER_MINUTE;
  const options = useMemo<InviteOption[]>(() => {
    if (isFull) {
      return [];
    }
    const people = (currentResults ?? [])
      .flatMap(({ results }) => results)
      .flatMap((result): InviteOption[] => {
        const email = result.user?.email;
        if (!email || unavailable.has(email.toLowerCase())) {
          return [];
        }
        return [
          {
            value: email.toLowerCase(),
            kind: 'person',
            email,
            name: result.name,
            result,
          },
        ];
      });
    const canAddEmail =
      isValidEmail(typed) &&
      !unavailable.has(typed.toLowerCase()) &&
      !people.some((person) => person.value === typed.toLowerCase());

    return canAddEmail ? [...people, toEmailOption(typed)] : people;
  }, [currentResults, unavailable, typed, isFull]);

  const emailCount = picked.filter((option) => option.kind === 'email').length;
  let submitLabel = t('phaseAddPeopleAction', { kind });
  if (picked.length > 0) {
    submitLabel =
      !isDraft && emailCount === picked.length
        ? t('phaseSendInvitationsAction', { count: picked.length })
        : t('phaseAddCountAction', { count: picked.length });
  }

  let hint: ReactNode = null;
  if (failedCount > 0) {
    hint = t('inviteesAddError', { count: failedCount });
  } else if (isFull) {
    hint = t('phaseInviteLimit', { count: PHASE_INVITEE_ADDS_PER_MINUTE });
  } else if (options.length > 0 || picked.length > 0) {
    hint = null;
  } else if (typed.length < 2) {
    hint = t(isDraft ? 'phaseInviteHintDraft' : 'phaseInviteHint');
  } else if (isError) {
    hint = t('adminSearchError');
  } else if (!isFetching && !isAwaitingResults) {
    hint = t('phaseInviteNoMatch');
  }

  const submit = async () => {
    onSubmitting(true);
    const results = await Promise.allSettled(
      picked.map((option) => onInvite(option.email)),
    );
    const failed = picked.filter(
      (_, index) => results[index]?.status === 'rejected',
    );
    const addedCount = picked.length - failed.length;
    if (addedCount > 0) {
      toast.success(
        t(isDraft ? 'inviteesAddedStatus' : 'inviteesInvitedStatus', {
          count: addedCount,
        }),
      );
    }
    onSubmitting(false);
    if (failed.length === 0) {
      onDone();
      return;
    }
    setPicked(failed);
    setFailedCount(failed.length);
  };

  return (
    <>
      <div className="flex flex-1 flex-col gap-4 px-6 pt-6 pb-8">
        <Combobox
          items={options}
          value={picked}
          multiple
          filter={null}
          disabled={isSubmitting}
          inputValue={query}
          onInputValueChange={(value) => setQuery(value)}
          onValueChange={(next: InviteOption[]) => {
            setPicked(next.slice(0, PHASE_INVITEE_ADDS_PER_MINUTE));
            setFailedCount(0);
            setQuery('');
          }}
          itemToStringLabel={(option: InviteOption) => option.name}
          isItemEqualToValue={(a: InviteOption, b: InviteOption) =>
            a.value === b.value
          }
        >
          <ComboboxChips className="w-full gap-2 p-2 has-data-[slot=combobox-chip]:px-2">
            {picked.map((option) => (
              <ComboboxChip
                key={option.value}
                removeLabel={t('inviteeRemoveLabel', { name: option.name })}
                className={cn(
                  'h-7 max-w-full gap-1.5 border bg-background px-2.5 text-foreground [&_[data-slot=combobox-chip-remove]]:size-6',
                  option.kind === 'email' &&
                    'border-dashed border-input text-muted-foreground',
                )}
              >
                {option.kind === 'person' ? (
                  <ProfileAvatar
                    profile={option.result}
                    withLink={false}
                    alt=""
                    className="size-4 shrink-0"
                  />
                ) : (
                  <LuMail className="size-3.5 shrink-0" aria-hidden />
                )}
                <bdi className="truncate">{option.name}</bdi>
              </ComboboxChip>
            ))}
            <ComboboxChipsInput
              autoFocus
              className="min-w-20 px-1 py-1"
              aria-label={t('phaseInviteInputLabel')}
              aria-describedby={hintId}
              placeholder={picked.length > 0 ? '' : t('phaseInviteInputLabel')}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData('text').trim();
                if (!/[\s,;]/.test(pasted)) {
                  return;
                }
                event.preventDefault();
                const seen = new Set(unavailable);
                const added = pasted.split(/[\s,;]+/).flatMap((part) => {
                  const email = part.toLowerCase();
                  if (!isValidEmail(part) || seen.has(email)) {
                    return [];
                  }
                  seen.add(email);
                  return [toEmailOption(part)];
                });
                setPicked((current) =>
                  [...current, ...added].slice(
                    0,
                    PHASE_INVITEE_ADDS_PER_MINUTE,
                  ),
                );
                setFailedCount(0);
                setQuery('');
              }}
            />
          </ComboboxChips>
          {options.length > 0 ? (
            <ComboboxContent sideOffset={4}>
              <ComboboxList>
                {(option: InviteOption) => (
                  <ComboboxItem
                    key={option.value}
                    value={option}
                    className="gap-3 p-2"
                  >
                    {option.kind === 'email' ? (
                      <>
                        <span
                          className="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-input text-muted-foreground"
                          aria-hidden
                        >
                          <LuMail className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {tDecisions('inviteEmailAction', {
                            email: isolateBidi(option.email),
                          })}
                        </span>{' '}
                        <span className="shrink-0 text-sm text-muted-foreground">
                          {t(
                            isDraft
                              ? 'phaseInviteEmailNoteDraft'
                              : 'phaseInviteEmailNote',
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <ProfileAvatar
                          profile={option.result}
                          withLink={false}
                          alt=""
                          className="size-8 shrink-0"
                        />
                        <span
                          dir="auto"
                          className="min-w-0 flex-1 truncate ltr:text-left rtl:text-right"
                        >
                          {option.name}
                        </span>{' '}
                        <span
                          dir="auto"
                          className="min-w-0 shrink truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
                        >
                          {option.email}
                        </span>
                      </>
                    )}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          ) : null}
        </Combobox>
        <p
          id={hintId}
          aria-live="polite"
          className={cn(
            'min-h-5 text-sm',
            failedCount > 0 ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {hint}
        </p>
      </div>
      <DialogFooter className="sm:justify-between">
        <DialogClose
          render={<Button variant="outline" disabled={isSubmitting} />}
        >
          {tShared('Cancel')}
        </DialogClose>
        <Button
          disabled={picked.length === 0 || isSubmitting}
          onClick={() => void submit()}
        >
          {submitLabel}
        </Button>
      </DialogFooter>
    </>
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
        const count = counts[index]?.inviteeCount ?? 0;
        return (
          <li key={source.id}>
            <Button
              variant="outline"
              className={cn(
                'h-auto w-full justify-start gap-3 p-3.5 text-start',
                FOCUSABLE_DISABLED_CLASS,
              )}
              disabled={count === 0 || isCopying}
              // A phase with nobody on its list has nothing to copy, so only it is natively disabled:
              // a copy in flight must find focus still on its button, inside the dialog.
              focusableWhenDisabled={count > 0}
              onClick={() => onCopy(source)}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                <LuUsers className="size-4" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  dir="auto"
                  className="truncate font-strong ltr:text-left rtl:text-right"
                >
                  {source.name}
                </span>
                <span className="text-sm font-normal text-muted-foreground">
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

const toEmailOption = (email: string): InviteOption => ({
  value: email.toLowerCase(),
  kind: 'email',
  email,
  name: email,
});
