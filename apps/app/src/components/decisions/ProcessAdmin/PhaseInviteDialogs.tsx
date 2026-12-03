'use client';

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
import { type ReactNode, useRef, useState } from 'react';
import { LuUsers } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PersonOrEmailPicker } from './ProcessAdminsPanel';
import type { PhaseInviteesState } from './usePhaseInvitees';

interface CopySource {
  phaseId: string;
  name?: string;
  count: number;
}

export function PhaseInviteDialog({
  open,
  onOpenChange,
  title,
  takenEmails,
  onInvite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  takenEmails: Set<string>;
  onInvite: PhaseInviteesState['invite'];
}) {
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setLastAdded(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-md" initialFocus={inputRef}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t('phaseInviteDialogDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2 px-6 py-4">
          <PersonOrEmailPicker
            inputRef={inputRef}
            takenEmails={takenEmails}
            onPick={(option) => {
              const person =
                option.kind === 'person'
                  ? {
                      email: option.email,
                      name: option.result.name,
                      profile: option.result,
                    }
                  : { email: option.email };
              onInvite(person);
              setLastAdded(person.name ?? person.email);
            }}
          />
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {lastAdded
              ? t.rich('inviteeAddedStatus', { name: lastAdded, bdi })
              : null}
          </p>
        </div>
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
  sources,
  onCopy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: CopySource[];
  onCopy: (source: CopySource) => void;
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
        <ul className="flex flex-col gap-2 px-6 pt-2 pb-6">
          {sources.map((source) => (
            <li key={source.phaseId}>
              <Button
                variant="outline"
                className="h-auto w-full justify-start gap-3 p-3 text-start"
                onClick={() => onCopy(source)}
              >
                <LuUsers className="size-4 shrink-0" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span
                    dir="auto"
                    className="truncate font-strong ltr:text-left rtl:text-right"
                  >
                    {source.name || source.phaseId}
                  </span>
                  <span className="font-normal text-muted-foreground">
                    {t('phaseInviteeCount', { count: source.count })}
                  </span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;
