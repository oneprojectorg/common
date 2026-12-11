'use client';

import type { SortableItemControls } from '@op/sense/Sortable';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import type { FieldView } from '../proposalTemplate';
import { AdminChoicesEditor } from './AdminChoicesEditor';
import { AdminFieldCard } from './AdminFieldCard';
import { AdminSettingSwitch } from './AdminFieldSettings';

export function CategoryFieldCard({
  field,
  allowMultiple,
  errors,
  controls,
  isNew,
  onNewComplete,
  onOptionsChange,
  onRequiredChange,
  onAllowMultipleChange,
  onRemove,
}: {
  field: FieldView;
  allowMultiple: boolean;
  errors?: readonly TranslationKey[];
  controls: SortableItemControls;
  isNew: boolean;
  onNewComplete: () => void;
  onOptionsChange: (labels: string[]) => void;
  onRequiredChange: (isRequired: boolean) => void;
  onAllowMultipleChange: (allowMultiple: boolean) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();

  return (
    <AdminFieldCard
      id={field.id}
      label={field.label.trim() || t('decisions.categoryLabel')}
      isRequired={field.required}
      controls={controls}
      errors={errors}
      isNew={isNew}
      onNewComplete={onNewComplete}
      settings={
        <>
          <AdminSettingSwitch
            label={t('decisions.processBuilder.requiredLabel')}
            checked={field.required}
            onCheckedChange={onRequiredChange}
          />
          <AdminSettingSwitch
            label={t('decisions.processAdmin.allowMultipleCategoriesLabel')}
            checked={allowMultiple}
            onCheckedChange={onAllowMultipleChange}
          />
        </>
      }
      onDelete={onRemove}
    >
      <AdminChoicesEditor
        initialChoices={field.options.map((option) => option.value)}
        minChoices={0}
        errors={errors}
        onChange={onOptionsChange}
      />
    </AdminFieldCard>
  );
}
