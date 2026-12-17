'use client';

import type {
  FormSchemaFilter,
  FormSchemaFilterField,
  FormSchemaFilterFieldCounts,
  FormSchemaFilterValue,
} from '@op/common/client';
import { Accordion } from '@op/sense/Accordion';
import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { Checkbox } from '@op/sense/Checkbox';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@op/sense/Sheet';
import { LuListFilter } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { FilterOption, FilterSection } from './FilterSheetParts';
import { countSelectedValues } from './useFormSchemaFilter';

interface FormSchemaFilterSheetProps {
  fields: FormSchemaFilterField[];
  /** Option counts for `fields`. Omit while they load: the options show no count. */
  counts?: FormSchemaFilterFieldCounts[];
  filter: FormSchemaFilter;
  onChange: (filter: FormSchemaFilter) => void;
  onClear: () => void;
  resultCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const FormSchemaFilterSheet = ({
  fields,
  counts,
  filter,
  onChange,
  onClear,
  resultCount,
  open,
  onOpenChange,
}: FormSchemaFilterSheetProps) => {
  const t = useTranslations('decisions.formSchemaFilter');
  const activeFilterCount = countSelectedValues(filter);
  const countsByOption = new Map(
    counts?.flatMap((field) =>
      field.options.map((option) => [
        getOptionKey(field.key, option.value),
        option.count,
      ]),
    ),
  );

  const toggleValue = ({
    key,
    value,
    isSelected,
  }: {
    key: string;
    value: FormSchemaFilterValue;
    isSelected: boolean;
  }) => {
    const { [key]: current = [], ...otherFields } = filter;
    const values = isSelected
      ? [...current, value]
      : current.filter((selected) => selected !== value);
    onChange(
      values.length > 0 ? { ...otherFields, [key]: values } : otherFields,
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetTrigger render={<Button variant="outline" />}>
        <LuListFilter data-icon="inline-start" className="size-4" />
        {t('filterAction')}
        {activeFilterCount > 0 && (
          <>
            <Badge aria-hidden className="ms-1">
              {activeFilterCount}
            </Badge>
            <span className="sr-only">
              {t('activeFilterCount', { count: activeFilterCount })}
            </span>
          </>
        )}
      </SheetTrigger>
      <SheetContent side="inline-end" className="w-full gap-0 sm:max-w-sm">
        <SheetHeader className="border-b">
          <SheetTitle>{t('filterSheetTitle')}</SheetTitle>
        </SheetHeader>
        <Accordion
          multiple
          defaultValue={fields.map((field) => field.key)}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {fields.map((field) => (
            <FilterSection
              key={field.key}
              value={field.key}
              title={<bdi>{field.title}</bdi>}
            >
              <div
                role="group"
                aria-label={t('filterByFieldLabel', { field: field.title })}
              >
                {field.options.map((option) => (
                  <FilterOption
                    key={String(option.value)}
                    control={
                      <Checkbox
                        checked={
                          filter[field.key]?.includes(option.value) ?? false
                        }
                        onCheckedChange={(checked) =>
                          toggleValue({
                            key: field.key,
                            value: option.value,
                            isSelected: checked,
                          })
                        }
                      />
                    }
                    label={<bdi>{option.label}</bdi>}
                    count={
                      counts
                        ? (countsByOption.get(
                            getOptionKey(field.key, option.value),
                          ) ?? 0)
                        : null
                    }
                    formatCount={(count) => t('resultCount', { count })}
                  />
                ))}
              </div>
            </FilterSection>
          ))}
        </Accordion>
        <p className="sr-only" aria-live="polite">
          {t('resultCount', { count: resultCount })}
        </p>
        <SheetFooter className="flex-row items-center justify-between">
          <Button
            variant="link"
            disabled={activeFilterCount === 0}
            onClick={onClear}
          >
            {t('clearAllFiltersAction')}
          </Button>
          <SheetClose render={<Button />}>
            {t('showResultsAction', { count: resultCount })}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
};

/** A field key and a JSON-encoded value, so the string "1" and the number 1 stay apart. */
function getOptionKey(key: string, value: FormSchemaFilterValue): string {
  return `${key}\n${JSON.stringify(value)}`;
}
