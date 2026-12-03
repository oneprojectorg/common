'use client';

import { SYSTEM_FIELD_KEYS } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { CollapsibleConfigCard } from '@op/sense/CollapsibleConfigCard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Sortable } from '@op/sense/Sortable';
import { useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';

import {
  FieldCard,
  FieldCardDragPreview,
  FieldCardDropIndicator,
} from '../ProcessBuilder/stepContent/template/FieldCard';
import {
  getFieldIcon,
  getFieldLabelKey,
} from '../ProcessBuilder/stepContent/template/fieldRegistry';
import {
  type FieldType,
  type FieldView,
  type ProposalTemplateSchema,
  addField,
  changeFieldType,
  getField,
  getFieldErrors,
  getFieldOrder,
  getFieldSchema,
  getFields,
  removeField,
  reorderFields,
  setFieldRequired,
  updateFieldDescription,
  updateFieldLabel,
} from '../proposalTemplate';
import { updateProperty } from '../templateUtils';

const FORM_FIELD_TYPES: FieldType[] = ['short_text', 'long_text', 'dropdown'];

const EMPTY_FORM: ProposalTemplateSchema = { type: 'object', properties: {} };

/** The fields an admin builds on a collecting phase; the title is always there and cannot be edited. */
export function PhaseFormEditor({
  form = EMPTY_FORM,
  disabled,
  onFormChange,
}: {
  form?: ProposalTemplateSchema;
  disabled: boolean;
  onFormChange: (form: ProposalTemplateSchema) => void;
}) {
  const t = useTranslations();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [newFieldId, setNewFieldId] = useState<string | null>(null);
  const [errors, setErrors] = useState<ReadonlyMap<string, TranslationKey[]>>(
    () => new Map(),
  );
  const fields = getEditableFields(form);
  const titleLabel = t('decisions.processBuilder.proposalTitleLabel');
  const requiredLabel = t('decisions.processBuilder.requiredLabel');
  const optionalLabel = t('decisions.processBuilder.optionalLabel');

  const edit = (
    update: (current: ProposalTemplateSchema) => ProposalTemplateSchema,
  ) => onFormChange(withTitleField(update(form), titleLabel));

  const add = (type: FieldType) => {
    const id = crypto.randomUUID().slice(0, 8);
    edit((current) => addField(current, id, type, ''));
    setExpandedIds((current) => new Set(current).add(id));
    setNewFieldId(id);
  };

  const remove = (id: string) => {
    edit((current) => removeField(current, id));
    setErrors((current) => withoutKey(current, id));
  };

  const reorder = (items: FieldView[]) =>
    edit((current) =>
      reorderFields(current, [
        ...getFieldOrder(current).filter((id) => SYSTEM_FIELD_KEYS.has(id)),
        ...items.map((item) => item.id),
      ]),
    );

  const check = (id: string) =>
    setErrors((current) => {
      const field = getField(form, id);
      return field
        ? new Map(current).set(id, getFieldErrors(field))
        : withoutKey(current, id);
    });

  if (disabled) {
    return (
      <div className="flex flex-col gap-3">
        <CollapsibleConfigCard
          label={titleLabel}
          badgeLabel={requiredLabel}
          locked
        />
        {fields.map((field) => (
          <CollapsibleConfigCard
            key={field.id}
            label={field.label || t('decisions.processBuilder.untitledField')}
            badgeLabel={field.required ? requiredLabel : optionalLabel}
            locked
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <CollapsibleConfigCard
        label={titleLabel}
        badgeLabel={requiredLabel}
        locked
      />
      <Sortable
        items={fields}
        onChange={reorder}
        dragTrigger="handle"
        getItemLabel={(field) =>
          field.label || t('decisions.processBuilder.untitledField')
        }
        className="gap-3"
        renderDragPreview={([field]) =>
          field ? <FieldCardDragPreview field={field} /> : null
        }
        renderDropIndicator={FieldCardDropIndicator}
        aria-label={t('decisions.processBuilder.formFieldsHeading')}
      >
        {(field, controls) => (
          <FieldCard
            field={field}
            fieldSchema={getFieldSchema(form, field.id) ?? {}}
            errors={errors.get(field.id)}
            controls={controls}
            fieldTypes={FORM_FIELD_TYPES}
            isExpanded={expandedIds.has(field.id)}
            onExpandedChange={(isExpanded) =>
              setExpandedIds((current) => {
                const next = new Set(current);
                if (isExpanded) {
                  next.add(field.id);
                } else {
                  next.delete(field.id);
                }
                return next;
              })
            }
            isNew={field.id === newFieldId}
            onNewComplete={() => setNewFieldId(null)}
            onBlur={check}
            onRemove={remove}
            onUpdateLabel={(id, label) =>
              edit((current) => updateFieldLabel(current, id, label))
            }
            onUpdateDescription={(id, description) =>
              edit((current) =>
                updateFieldDescription(current, id, description || undefined),
              )
            }
            onUpdateRequired={(id, isRequired) =>
              edit((current) => setFieldRequired(current, id, isRequired))
            }
            onUpdateJsonSchema={(id, updates) =>
              edit((current) =>
                updateProperty(current, id, (schema) => ({
                  ...schema,
                  ...updates,
                })),
              )
            }
            onChangeFieldType={(id, type) =>
              edit((current) => changeFieldType(current, id, type))
            }
          />
        )}
      </Sortable>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="outline" className="w-full">
              <LuPlus aria-hidden />
              {t('decisions.processBuilder.addFieldAction')}
            </Button>
          }
        />
        <DropdownMenuContent>
          {FORM_FIELD_TYPES.map((type) => {
            const Icon = getFieldIcon(type);
            return (
              <DropdownMenuItem key={type} onClick={() => add(type)}>
                <Icon aria-hidden />
                {t(getFieldLabelKey(type))}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** True when a field lacks a name or usable choices, so the form is not ready to save. */
export function hasFormErrors(form: ProposalTemplateSchema | undefined) {
  return form
    ? getEditableFields(form).some((field) => getFieldErrors(field).length > 0)
    : false;
}

function getEditableFields(form: ProposalTemplateSchema): FieldView[] {
  return getFields(form).filter((field) => !SYSTEM_FIELD_KEYS.has(field.id));
}

function withTitleField(
  form: ProposalTemplateSchema,
  label: string,
): ProposalTemplateSchema {
  if (form.properties?.title) {
    return form;
  }
  return {
    ...form,
    properties: {
      title: { type: 'string', title: label, 'x-format': 'short-text' },
      ...form.properties,
    },
    'x-field-order': ['title', ...getFieldOrder(form)],
    required: ['title', ...(form.required ?? [])],
  };
}

function withoutKey<Value>(
  entries: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> {
  if (!entries.has(key)) {
    return entries;
  }
  const next = new Map(entries);
  next.delete(key);
  return next;
}
