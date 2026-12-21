'use client';

import { useDisplayTimeZone } from '@/hooks/useDisplayTimeZone';
import { DATE_TIME_FORMAT, formatDate } from '@/utils/formatting';
import { useRelativeTime } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@op/sense/Collapsible';
import { ItemGroup } from '@op/sense/Item';
import { cn } from '@op/sense/lib/utils';
import type { THistoryVersion } from '@tiptap-pro/provider';
import { useLocale } from 'next-intl';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from 'react';

import { useTranslations } from '@/lib/i18n';

import { useTiptapCollabProvider } from '../../../collaboration';
import { ProposalEditorAside } from '../../ProposalEditorAside';
import { RestoreProposalVersionModal } from './RestoreProposalVersionModal';

/** Show relative time (e.g. "5 minutes ago") for versions newer than 24 hours. */
const RELATIVE_TIME_THRESHOLD_MS = 24 * 60 * 60 * 1000;

interface ProposalVersionsAsideProps {
  /**
   * Controlled open state. Stays mounted while closed so the sheet can animate
   * out; versions come from the connected collab provider, not a request.
   */
  open: boolean;
  versionId: number | null;
  onSelectVersion: (versionId: number | null) => void;
  /** Resolves once the restore has settled, so the row can show progress. */
  onRestoreVersion: (versionId: number) => Promise<void>;
  onClose: () => void;
}

/**
 * Aside panel for proposal version history.
 *
 * Reads versions from the TipTap collaboration provider and delegates
 * restore actions to the parent via `onRestoreVersion`.
 */
export function ProposalVersionsAside({
  open,
  versionId,
  onSelectVersion,
  onRestoreVersion,
  onClose,
}: ProposalVersionsAsideProps) {
  const locale = useLocale();
  const t = useTranslations();
  // Null for a document on our Hocuspocus server, which has no versions here.
  const provider = useTiptapCollabProvider();
  const [isPending, startTransition] = useTransition();

  const readVersions = useCallback(
    () =>
      provider
        ? [...provider.getVersions()].sort((a, b) => b.version - a.version)
        : [],
    [provider],
  );

  const [versions, setVersions] = useState<THistoryVersion[]>(readVersions);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);

  useEffect(() => {
    if (!provider) {
      return;
    }

    const onUpdate = () => setVersions(readVersions());
    provider.watchVersions(onUpdate);
    return () => provider.unwatchVersions(onUpdate);
  }, [provider, readVersions]);

  const selectedVersion = useMemo(
    () => versions.find((version) => version.version === versionId) ?? null,
    [versionId, versions],
  );

  const selectedVersionDate = selectedVersion
    ? new Date(selectedVersion.date).toISOString()
    : null;

  function handleRestore() {
    if (versionId === null) {
      return;
    }

    // The callback must be async and awaited: a synchronous one ends the
    // transition before the mutation resolves, so `isPending` stays false and
    // every guard built on it — the modal's loading state, its
    // `disablePointerDismissal`, the disabled rows — never engages.
    startTransition(async () => {
      try {
        await onRestoreVersion(versionId);
      } finally {
        setIsRestoreModalOpen(false);
      }
    });
  }

  return (
    <>
      <ProposalEditorAside
        open={open}
        title={t('decisions.proposals.versionHistoryTitle')}
        onClose={onClose}
      >
        <ItemGroup className="gap-2">
          <VersionItem
            label={t('decisions.proposals.currentVersionLabel')}
            sublabel={t('decisions.proposals.latestVersionLabel')}
            isSelected={versionId === null}
            isPending={isPending}
            onSelect={() => onSelectVersion(null)}
          />

          {versions.map((version) => (
            <SavedVersionItem
              key={version.version}
              date={version.date}
              locale={locale}
              isSelected={versionId === version.version}
              isPending={isPending}
              onRestore={() => setIsRestoreModalOpen(true)}
              onSelect={() => onSelectVersion(version.version)}
            />
          ))}
        </ItemGroup>
      </ProposalEditorAside>

      {selectedVersion && (
        <RestoreProposalVersionModal
          isOpen={isRestoreModalOpen}
          isPending={isPending}
          versionDate={selectedVersionDate ?? ''}
          onClose={() => setIsRestoreModalOpen(false)}
          onConfirm={handleRestore}
        />
      )}
    </>
  );
}

/**
 * One row of the history list (Figma 17955:8511), 76px collapsed / 120px with
 * the restore action revealed.
 *
 * Selection drives `open`, so a click always selects — a self-toggling row
 * would collapse while still being previewed. The trigger is the button, not
 * the row: a `<button>` inside a `<button>` swallows the inner one's clicks.
 */
function VersionItem({
  label,
  sublabel,
  isSelected,
  isPending,
  onRestore,
  onSelect,
}: {
  label: string;
  sublabel: string;
  isSelected: boolean;
  isPending: boolean;
  onRestore?: () => void;
  onSelect: () => void;
}) {
  const t = useTranslations();

  const rowClassName = cn(
    'w-full rounded-lg transition-colors',
    isSelected ? 'bg-accent' : 'hover:bg-muted',
  );
  const triggerClassName = cn(
    'flex w-full flex-col items-start gap-0.5 rounded-lg px-4 pt-4 text-start',
    // 16px collapsed, 12px expanded — Figma's 76 / 120.
    isSelected ? 'pb-3' : 'pb-4',
  );
  // `bare`: own look, but keep the focus ring and disabled handling a raw
  // `<button>` would drop.
  const rowButton = (
    <Button
      variant="bare"
      onClick={onSelect}
      disabled={isPending}
      aria-current={isSelected ? 'true' : undefined}
    />
  );
  const rowContent = (
    <>
      <span className="text-base font-strong">{label}</span>
      <span className="text-sm text-muted-foreground">{sublabel}</span>
    </>
  );

  // No restore action means no panel, so no Collapsible: a trigger without one
  // still advertises `aria-expanded` and points `aria-controls` at an id that
  // never renders. That row ("Current version") is a plain button.
  if (!onRestore) {
    return (
      <div role="listitem" className={rowClassName}>
        <Button
          variant="bare"
          onClick={onSelect}
          disabled={isPending}
          aria-current={isSelected ? 'true' : undefined}
          className={triggerClassName}
        >
          {rowContent}
        </Button>
      </div>
    );
  }

  return (
    <Collapsible
      open={isSelected}
      render={<div role="listitem" />}
      className={rowClassName}
    >
      <CollapsibleTrigger render={rowButton} className={triggerClassName}>
        {rowContent}
      </CollapsibleTrigger>

      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 ease-out data-ending-style:h-0 data-starting-style:h-0">
        <div className="px-4 pb-4">
          <Button size="sm" onClick={onRestore} disabled={isPending}>
            {t('decisions.proposals.restoreVersionAction')}
          </Button>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function SavedVersionItem({
  date,
  locale,
  isSelected,
  isPending,
  onRestore,
  onSelect,
}: {
  date: number;
  locale: string;
  isSelected: boolean;
  isPending: boolean;
  onRestore: () => void;
  onSelect: () => void;
}) {
  const t = useTranslations();
  const timeZone = useDisplayTimeZone();
  const createdAt = new Date(date).toISOString();
  const relativeTime = useRelativeTime(createdAt, { style: 'long' });
  const isRecent = Date.now() - date < RELATIVE_TIME_THRESHOLD_MS;

  const label = isRecent
    ? relativeTime
    : formatDate(createdAt, locale, { ...DATE_TIME_FORMAT, timeZone });

  return (
    <VersionItem
      label={label}
      sublabel={t('decisions.proposals.autoSavedStatus')}
      isSelected={isSelected}
      isPending={isPending}
      onRestore={onRestore}
      onSelect={onSelect}
    />
  );
}
