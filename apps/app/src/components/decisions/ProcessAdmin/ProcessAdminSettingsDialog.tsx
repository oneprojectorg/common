'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import type { ProcessInstance } from '@op/api/encoders';
import { PROCESS_NAME_MIN_LENGTH } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import { Field, FieldError, FieldLabel, FieldTitle } from '@op/sense/Field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@op/sense/InputGroup';
import { Skeleton } from '@op/sense/Skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@op/sense/Tabs';
import { toast } from '@op/sense/Toast';
import { Suspense, useId, useState } from 'react';
import { LuCopy, LuGlobe, LuSettings } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { CharacterCounter } from '@/components/collaboration/CharacterCounter';

import { PROCESS_NAME_INPUT_MAX_LENGTH } from '../processName';
import { ProcessAdminStewardSelect } from './ProcessAdminSteward';
import { ProcessAdminVisibilityOptions } from './ProcessAdminVisibilityOptions';
import { ProcessAdminsPanel } from './ProcessAdminsPanel';
import { useSaveInstance } from './useSaveInstance';

const SECTIONS = ['details', 'admins', 'visibility'] as const;
type SettingsSection = (typeof SECTIONS)[number];

const PANEL_CLASSNAME = 'min-w-0 flex-1 overflow-y-auto p-6';

interface NameEdit {
  value: string;
  nameAtStart: string;
}

interface ProcessAdminSettingsDialogProps {
  slug: string;
  name: string;
  instance: ProcessInstance;
}

export function ProcessAdminSettingsDialog({
  slug,
  name,
  instance,
}: ProcessAdminSettingsDialogProps) {
  const t = useTranslations('decisions');
  const [section, setSection] = useState<SettingsSection>('details');
  // Held above the dialog content so the visibility lock outlives a closed dialog.
  const saveVisibility = useSaveInstance(slug);
  const sectionLabels: Record<SettingsSection, string> = {
    details: t('processAdmin.detailsSection'),
    admins: t('processAdmin.adminsSection'),
    visibility: t('processAdmin.visibilitySection'),
  };

  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) {
          setSection('details');
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="outline"
            aria-label={t('settingsAction')}
            className="max-md:size-11 max-md:px-0"
          />
        }
      >
        <LuSettings className="size-4" aria-hidden />
        <span className="max-md:hidden">{t('settingsAction')}</span>
      </DialogTrigger>
      <DialogContent className="gap-0 p-0 sm:max-w-160">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>{t('settingsAction')}</DialogTitle>
        </DialogHeader>
        <Tabs
          value={section}
          onValueChange={(value) => {
            if (isSection(value)) {
              setSection(value);
            }
          }}
          orientation="vertical"
          className="flex min-h-0 flex-col gap-0 sm:h-130 sm:flex-row"
        >
          <TabsList
            variant="sidebar"
            aria-label={t('processAdmin.settingsSectionsLabel')}
            className="w-full shrink-0 border-b p-2 group-data-vertical/tabs:h-auto sm:w-48 sm:border-e sm:border-b-0"
          >
            {SECTIONS.map((item) => (
              <TabsTrigger key={item} value={item}>
                {sectionLabels[item]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="details" keepMounted className={PANEL_CLASSNAME}>
            <DetailsSection slug={slug} name={name} instance={instance} />
          </TabsContent>
          <TabsContent value="admins" className={PANEL_CLASSNAME}>
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {t('processAdmin.manageAdminsDescription')}
              </p>
              {instance.profileId ? (
                <ProcessAdminsPanel profileId={instance.profileId} />
              ) : null}
            </div>
          </TabsContent>
          <TabsContent
            value="visibility"
            keepMounted
            className={PANEL_CLASSNAME}
          >
            <VisibilitySection
              saveInstance={saveVisibility}
              instanceId={instance.id}
              isPrivate={Boolean(instance.instanceData.config?.isPrivate)}
            />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function DetailsSection({
  slug,
  name,
  instance,
}: {
  slug: string;
  name: string;
  instance: ProcessInstance;
}) {
  const instanceId = instance.id;
  const t = useTranslations('decisions.processAdmin');
  const tShared = useTranslations();
  const nameId = useId();
  const counterId = useId();
  const errorId = useId();
  const [edit, setEdit] = useState<NameEdit | null>(null);
  const saveInstance = useSaveInstance(slug);
  const shownName =
    (saveInstance.isPending ? saveInstance.variables.name : undefined) ?? name;
  const draft = edit?.value ?? shownName;

  const trimmed = draft.trim();
  const isTooShort = trimmed.length < PROCESS_NAME_MIN_LENGTH;

  const commitName = () => {
    if (edit === null || isTooShort) {
      return;
    }
    setEdit(null);
    // An edit that ends where it started saves nothing, so it cannot undo another admin's rename.
    if (trimmed === edit.nameAtStart || trimmed === shownName) {
      return;
    }
    const failedEdit = { value: trimmed, nameAtStart: edit.nameAtStart };
    saveInstance.mutate(
      { instanceId, name: trimmed },
      { onError: () => setEdit((current) => current ?? failedEdit) },
    );
  };

  const processUrl =
    typeof window === 'undefined'
      ? `/decisions/${slug}`
      : `${window.location.origin}/decisions/${slug}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(processUrl);
      toast.success(t('linkCopied'));
    } catch {
      toast.error(t('linkCopyFailed'));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Field>
        <FieldLabel htmlFor={nameId}>{t('processNameLabel')}</FieldLabel>
        <InputGroup>
          <InputGroupInput
            id={nameId}
            value={draft}
            maxLength={PROCESS_NAME_INPUT_MAX_LENGTH}
            autoFocus
            dir="auto"
            aria-invalid={isTooShort || undefined}
            aria-describedby={
              isTooShort ? `${counterId} ${errorId}` : counterId
            }
            onChange={(event) => {
              const { value } = event.target;
              setEdit((current) => ({
                value,
                nameAtStart: current?.nameAtStart ?? shownName,
              }));
            }}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                commitName();
              }
            }}
          />
          <InputGroupAddon align="inline-end">
            <CharacterCounter
              id={counterId}
              count={draft.length}
              max={PROCESS_NAME_INPUT_MAX_LENGTH}
            />
          </InputGroupAddon>
        </InputGroup>
        {isTooShort ? (
          <FieldError id={errorId}>
            {t('processNameTooShort', { min: PROCESS_NAME_MIN_LENGTH })}
          </FieldError>
        ) : null}
      </Field>
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={<Skeleton className="h-9 w-full" />}>
          <ProcessAdminStewardSelect slug={slug} instance={instance} />
        </Suspense>
      </APIErrorBoundary>
      <div className="flex flex-col gap-2">
        <FieldTitle>{t('processLinkLabel')}</FieldTitle>
        <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2">
          <LuGlobe
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <span dir="ltr" className="min-w-0 flex-1 truncate text-sm">
            {processUrl}
          </span>
          <Button variant="ghost" size="sm" onClick={copyLink}>
            <LuCopy className="size-4" aria-hidden />
            {tShared('Copy')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function VisibilitySection({
  saveInstance,
  instanceId,
  isPrivate,
}: {
  saveInstance: ReturnType<typeof useSaveInstance>;
  instanceId: string;
  isPrivate: boolean;
}) {
  const t = useTranslations('decisions.processAdmin');
  const shownPrivate = saveInstance.isPending
    ? (saveInstance.variables.config?.isPrivate ?? isPrivate)
    : isPrivate;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {t('visibilityDescription')}
      </p>
      <ProcessAdminVisibilityOptions
        isPrivate={shownPrivate}
        // Locked while a save runs, so the last save to finish cannot beat the last choice.
        disabled={saveInstance.isPending}
        onChange={(nextIsPrivate) => {
          saveInstance.mutate({
            instanceId,
            config: { isPrivate: nextIsPrivate },
          });
        }}
      />
    </div>
  );
}

function isSection(value: unknown): value is SettingsSection {
  return SECTIONS.some((section) => section === value);
}
