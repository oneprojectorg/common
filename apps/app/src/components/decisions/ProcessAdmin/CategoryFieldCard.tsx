'use client';

import type { SortableItemControls } from '@op/sense/Sortable';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import type { FieldView } from '../proposalTemplate';
import { AdminChoicesEditor } from './AdminChoicesEditor';
import { AdminFieldItem } from './AdminFieldCard';

export function CategoryFieldCard({
  field,
  errors = [],
  controls,
  isNew,
  onNewComplete,
  onBlur,
  onOptionsChange,
  onRemove,
}: {
  field: FieldView;
  errors?: TranslationKey[];
  controls: SortableItemControls;
  isNew: boolean;
  onNewComplete: () => void;
  onBlur: () => void;
  onOptionsChange: (labels: string[]) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();

  return (
    <AdminFieldItem
      id={field.id}
      label={field.label.trim() || t('decisions.categoryLabel')}
      isRequired={field.required}
      controls={controls}
      errors={errors}
      isNew={isNew}
      onNewComplete={onNewComplete}
      onBlur={onBlur}
      onDelete={onRemove}
    >
      <AdminChoicesEditor
        initialChoices={field.options.map((option) => option.value)}
        minChoices={0}
        onChange={onOptionsChange}
      />
    </AdminFieldItem>
  );
}
