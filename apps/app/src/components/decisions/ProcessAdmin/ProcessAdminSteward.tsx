'use client';

import { getPublicUrl } from '@/utils';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import type { ProcessInstance } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Field, FieldLabel } from '@op/sense/Field';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { Spinner } from '@op/sense/Spinner';
import { type ReactNode, useId } from 'react';
import { LuChevronDown } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { type StewardOption, useStewardOptions } from '../useStewardOptions';
import { useSaveInstance } from './useSaveInstance';

/** The draft hero's steward as a menu of the profiles you administer, or a prompt to choose one when there is none. Renders `fallback` when you may not change it. */
export function ProcessAdminStewardMenu({
  slug,
  instance,
  name,
  fallback,
}: {
  slug: string;
  instance: ProcessInstance;
  name: string | null;
  fallback: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');
  const hintId = useId();
  const { options, canChange } = useAdminStewardOptions(instance);
  const saveInstance = useSaveInstance(slug);
  const pendingId = saveInstance.isPending
    ? saveInstance.variables.stewardProfileId
    : undefined;
  const shownId = pendingId ?? instance.steward?.id;
  const shownSteward = options.find((option) => option.id === shownId);

  if (!canChange) {
    return fallback;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="bare"
              disabled={saveInstance.isPending}
              aria-describedby={hintId}
              className="h-auto gap-1 rounded-md px-1.5 py-0.5 text-base font-normal underline hover:bg-primary/10"
            />
          }
        >
          {saveInstance.isPending ? (
            <Spinner className="size-6" aria-label={t('savingStatus')} />
          ) : shownSteward ? (
            <StewardAvatar option={shownSteward} />
          ) : null}
          {shownSteward || name ? (
            <bdi>{shownSteward?.name ?? name}</bdi>
          ) : (
            t('chooseStewardAction')
          )}
          <LuChevronDown className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuRadioGroup
            value={shownId ?? null}
            onValueChange={(value) => {
              if (typeof value === 'string' && value !== instance.steward?.id) {
                saveInstance.mutate({
                  instanceId: instance.id,
                  stewardProfileId: value,
                });
              }
            }}
          >
            {options.map((option) => (
              <DropdownMenuRadioItem
                key={option.id}
                value={option.id}
                closeOnClick
              >
                <StewardAvatar option={option} />
                <bdi>{option.name}</bdi>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span id={hintId} className="sr-only">
        {t('changeStewardHint')}
      </span>
    </>
  );
}

/** Settings → Process details: the same choice as a labelled select. */
export function ProcessAdminStewardSelect({
  slug,
  instance,
}: {
  slug: string;
  instance: ProcessInstance;
}) {
  const t = useTranslations('decisions.processAdmin');
  const selectId = useId();
  const { options, canChange } = useAdminStewardOptions(instance);
  const saveInstance = useSaveInstance(slug);
  const stewardId = instance.steward?.id ?? null;
  const shownId = saveInstance.isPending
    ? (saveInstance.variables.stewardProfileId ?? stewardId)
    : stewardId;
  const names = Object.fromEntries(
    options.map((option) => [option.id, option.name]),
  );

  return (
    <Field>
      <FieldLabel htmlFor={selectId}>{t('stewardLabel')}</FieldLabel>
      <Select
        value={shownId}
        disabled={!canChange || saveInstance.isPending}
        onValueChange={(value) => {
          if (typeof value === 'string' && value !== stewardId) {
            saveInstance.mutate({
              instanceId: instance.id,
              stewardProfileId: value,
            });
          }
        }}
        // Without `items`, SelectValue renders the raw id.
        items={names}
      >
        <SelectTrigger id={selectId} className="w-full">
          <SelectValue>
            {(value: string | null) =>
              value ? <bdi className="truncate">{names[value]}</bdi> : null
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                <StewardAvatar option={option} />
                <bdi>{option.name}</bdi>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

function StewardAvatar({ option }: { option: StewardOption }) {
  return (
    <ProfileAvatar
      name={option.name}
      {...getAvatarImageProps(getPublicUrl(option.avatarImageName))}
      alt=""
      size="sm"
    />
  );
}

function useAdminStewardOptions(instance: ProcessInstance) {
  const { userProfiles, options } = useStewardOptions(instance.steward);
  const ownerId = instance.owner?.id;
  const canChange =
    ownerId !== undefined &&
    userProfiles.some((profile) => profile.id === ownerId);

  return { options, canChange };
}
