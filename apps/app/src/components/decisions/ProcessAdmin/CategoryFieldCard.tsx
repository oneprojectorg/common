'use client';

import { Button } from '@op/sense/Button';
import { CollapsibleConfigCard } from '@op/sense/CollapsibleConfigCard';
import type { SortableItemControls } from '@op/sense/Sortable';
import { cn } from '@op/sense/lib/utils';
import { LuTrash2 } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { FieldConfigDropdownOptions } from '../ProcessBuilder/stepContent/template/FieldConfigDropdown';
import type { FieldView } from '../proposalTemplate';

/** The phase form's category: its choices are edited here, and filters and category review read them by label. */
export function CategoryFieldCard({
  field,
  errors = [],
  controls,
  isExpanded,
  onExpandedChange,
  onBlur,
  onOptionsChange,
  onRemove,
}: {
  field: FieldView;
  errors?: TranslationKey[];
  controls: SortableItemControls;
  isExpanded: boolean;
  onExpandedChange: (isExpanded: boolean) => void;
  onBlur: () => void;
  onOptionsChange: (labels: string[]) => void;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const label = field.label || t('decisions.categoryLabel');

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onBlur();
        }
      }}
    >
      <CollapsibleConfigCard
        label={label}
        badgeLabel={
          field.required
            ? t('decisions.processBuilder.requiredLabel')
            : t('decisions.processBuilder.optionalLabel')
        }
        isCollapsible
        isExpanded={isExpanded}
        onExpandedChange={onExpandedChange}
        controls={controls}
        dragHandleAriaLabel={t('decisions.processBuilder.dragFieldLabel', {
          field: label,
        })}
        className={cn(errors.length > 0 && 'border-destructive')}
      >
        <FieldConfigDropdownOptions
          initialOptions={field.options}
          minOptions={0}
          onOptionsChange={(options) =>
            onOptionsChange(options.map((option) => option.value))
          }
        />
        <div aria-live="polite" className="space-y-1">
          {errors.map((error) => (
            <p key={error} className="text-destructive">
              {t(error)}
            </p>
          ))}
        </div>
        <div className="flex justify-end border-t pt-4">
          <Button variant="destructive" size="sm" onClick={onRemove}>
            <LuTrash2 className="size-4" aria-hidden />
            {t('Delete')}
          </Button>
        </div>
      </CollapsibleConfigCard>
    </div>
  );
}
