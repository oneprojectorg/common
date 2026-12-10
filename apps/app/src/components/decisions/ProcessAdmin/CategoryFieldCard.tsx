'use client';

import type { SortableItemControls } from '@op/sense/Sortable';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import type { FieldView } from '../proposalTemplate';
import { AdminChoicesEditor } from './AdminChoicesEditor';
import { AdminFieldCard } from './AdminFieldCard';

export function CategoryFieldCard({
  field,
  errors,
  controls,
  isNew,
  onNewComplete,
  onOptionsChange,
  onRemove,
}: {
  field: FieldView;
  /** The field's errors once a save attempt revealed them. */
  errors?: readonly TranslationKey[];
  controls: SortableItemControls;
  isNew: boolean;
  onNewComplete: () => void;
  onOptionsChange: (labels: string[]) => void;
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
