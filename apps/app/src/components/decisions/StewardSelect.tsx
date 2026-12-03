'use client';

import { Field, FieldLabel } from '@op/sense/Field';
import { RequiredAsterisk } from '@op/sense/RequiredAsterisk';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { useEffect } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useStewardOptions } from './useStewardOptions';

export const StewardSelect = ({
  stewardProfileId,
  onSelectionChange,
  currentSteward,
}: {
  stewardProfileId: string;
  onSelectionChange: (key: string) => void;
  currentSteward?: { id: string; name: string | null } | null;
}) => {
  const t = useTranslations();
  const { userProfiles, options: profileItems } =
    useStewardOptions(currentSteward);

  const defaultProfileId = userProfiles[0]?.id;
  useEffect(() => {
    if (defaultProfileId && !stewardProfileId) {
      onSelectionChange(defaultProfileId);
    }
  }, [defaultProfileId, stewardProfileId, onSelectionChange]);

  return (
    <Field>
      <FieldLabel htmlFor="steward-select">
        {t('decisions.processBuilder.stewardQuestion')} <RequiredAsterisk />
      </FieldLabel>
      <Select
        required
        value={stewardProfileId || defaultProfileId || null}
        onValueChange={(value) => onSelectionChange(value as string)}
        // Without `items`, SelectValue renders the raw id.
        items={Object.fromEntries(
          profileItems.map((profile) => [profile.id, profile.name]),
        )}
      >
        <SelectTrigger id="steward-select" className="w-full">
          <SelectValue placeholder={t('Select')} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {profileItems.map((profile) => (
              <SelectItem key={profile.id} value={profile.id}>
                {profile.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
};
