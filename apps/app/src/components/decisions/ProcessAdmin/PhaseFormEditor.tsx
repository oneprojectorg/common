'use client';

import type { XFormatPropertySchema } from '@op/common/client';
import { Accordion } from '@op/sense/Accordion';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Sortable } from '@op/sense/Sortable';
import { useCallback, useRef, useState } from 'react';
import { LuPlus, LuTags } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { FieldCardDropIndicator } from '../ProcessBuilder/stepContent/template/FieldCard';
import {
  getFieldConfigComponent,
  getFieldIcon,
  getFieldLabelKey,
} from '../ProcessBuilder/stepContent/template/fieldRegistry';
import {
  type FieldType,
  type FieldView,
  type CategorySettings,
  type ProposalTemplateSchema,
  BUDGET_FIELD_KEY,
  CATEGORY_FIELD_KEY,
  addCategoryField,
  addField,
  changeFieldType,
  createFieldId,
  ensureTitleField,
  LOCATION_FIELD_KEY,
  getFieldIdForType,
  getFieldErrors,
  getFieldOrder,
  getFieldSchema,
  getFormFields,
  removeField,
  renameField,
  reorderFields,
  setCategoryOptions,
  setFieldRequired,
  updateFieldDescription,
  updateFieldLabel,
} from '../proposalTemplate';
import { updateProperty } from '../templateUtils';
import { AdminChoicesEditor } from './AdminChoicesEditor';
import { AdminFieldBasics } from './AdminFieldBasics';
import {
  AdminFieldDragPreview,
  AdminFieldCard,
  AdminLockedField,
} from './AdminFieldCard';
import { AdminFieldSettings } from './AdminFieldSettings';
import { CategoryFieldCard } from './CategoryFieldCard';

const FORM_FIELD_TYPES: FieldType[] = [
  'short_text',
  'long_text',
  'dropdown',
  'money',
  'location',
];

const EMPTY_FORM: ProposalTemplateSchema = { type: 'object', properties: {} };

/** The title is always present and locked. */
export function PhaseFormEditor({
  form = EMPTY_FORM,
  categorySettings,
  disabled,
  onFormChange,
}: {
  form?: ProposalTemplateSchema;
  categorySettings: CategorySettings;
  disabled: boolean;
  onFormChange: (form: ProposalTemplateSchema) => void;
}) {
  const t = useTranslations();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [newFieldId, setNewFieldId] = useState<string | null>(null);
  const clearNewField = useCallback(() => setNewFieldId(null), []);
  const [retypedId, setRetypedId] = useState<string | null>(null);
  // A field shows its errors once focus has left it, or from the start when it arrived broken.
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        getFormFields(form)
          .filter((field) => getFieldErrors(field).length > 0)
          .map((field) => field.id),
      ),
  );
  const addFieldRef = useRef<HTMLButtonElement>(null);
  const fields = getFormFields(form);
  const hasLocation = getFieldSchema(form, LOCATION_FIELD_KEY) !== undefined;
  const hasBudget = getFieldSchema(form, BUDGET_FIELD_KEY) !== undefined;
  const hasCategory = getFieldSchema(form, CATEGORY_FIELD_KEY) !== undefined;
  const takenTypes = FORM_FIELD_TYPES.filter(
    (type) =>
      (type === 'location' && hasLocation) || (type === 'money' && hasBudget),
  );
  const titleLabel = t('decisions.processBuilder.proposalTitleLabel');
  const untitledLabel = t('decisions.processBuilder.untitledField');

  const edit = (
    update: (current: ProposalTemplateSchema) => ProposalTemplateSchema,
  ) => onFormChange(ensureTitleField(update(form), titleLabel));

  const add = (type: FieldType) => {
    const id = getAdminFieldId(createFieldId(), type);
    edit((current) =>
      withLocationRequired(addField(current, id, type, ''), id),
    );
    setExpandedIds((current) => withMember(current, id, true));
    setNewFieldId(id);
  };

  const addCategory = () => {
    edit((current) =>
      addCategoryField(current, categorySettings, t('decisions.categoryLabel')),
    );
    setExpandedIds((current) => withMember(current, CATEGORY_FIELD_KEY, true));
    setNewFieldId(CATEGORY_FIELD_KEY);
  };

  const remove = (id: string) => {
    edit((current) => removeField(current, id));
    setCheckedIds((current) => withMember(current, id, false));
    addFieldRef.current?.focus();
  };

  const retype = (id: string, type: FieldType) => {
    const nextId = getAdminFieldId(id, type);
    edit((current) =>
      withLocationRequired(
        changeFieldType(renameField(current, id, nextId), nextId, type),
        nextId,
      ),
    );
    rekey([[id, nextId]]);
    setRetypedId(nextId === id ? null : nextId);
  };

  const rekey = (renames: [from: string, to: string][]) => {
    const apply = (members: ReadonlySet<string>) =>
      renames.reduce(
        (next, [from, to]) => withRenamed(next, from, to),
        members,
      );
    setExpandedIds(apply);
    setCheckedIds(apply);
  };

  const reorder = (items: FieldView[]) =>
    edit((current) => {
      const listed = new Set(items.map((item) => item.id));
      return reorderFields(current, [
        ...getFieldOrder(current).filter((id) => !listed.has(id)),
        ...items.map((item) => item.id),
      ]);
    });

  return (
    <div className="flex flex-col gap-3">
      <AdminLockedField
        label={t('decisions.processAdmin.titleField')}
        isRequired
      />
      {disabled ? (
        fields.map((field) => (
          <AdminLockedField
            key={field.id}
            label={field.label || untitledLabel}
            isRequired={field.required}
          />
        ))
      ) : (
        <>
          <Accordion
            multiple
            value={[...expandedIds]}
            onValueChange={(open) => setExpandedIds(new Set(open.map(String)))}
            className="gap-3"
          >
            <Sortable
              items={fields}
              onChange={reorder}
              dragTrigger="handle"
              getItemLabel={(field) => field.label || untitledLabel}
              className="gap-3"
              renderDragPreview={([field]) =>
                field ? (
                  <AdminFieldDragPreview label={field.label || untitledLabel} />
                ) : null
              }
              renderDropIndicator={FieldCardDropIndicator}
              aria-label={t('decisions.processBuilder.formFieldsHeading')}
            >
              {(field, controls) => {
                const errors = checkedIds.has(field.id)
                  ? getFieldErrors(field)
                  : [];
                const markChecked = () =>
                  setCheckedIds((current) =>
                    withMember(current, field.id, true),
                  );
                if (field.id === CATEGORY_FIELD_KEY) {
                  return (
                    <CategoryFieldCard
                      field={field}
                      errors={errors}
                      controls={controls}
                      isNew={field.id === newFieldId}
                      onNewComplete={clearNewField}
                      onBlur={markChecked}
                      onOptionsChange={(labels) =>
                        edit((current) => setCategoryOptions(current, labels))
                      }
                      onRemove={() => remove(field.id)}
                    />
                  );
                }
                const label = field.label || untitledLabel;
                const ConfigComponent = getFieldConfigComponent(
                  field.fieldType,
                );
                const updateSchema = (
                  updates: Partial<XFormatPropertySchema>,
                ) =>
                  edit((current) =>
                    updateProperty(current, field.id, (schema) => ({
                      ...schema,
                      ...updates,
                    })),
                  );
                return (
                  <AdminFieldCard
                    id={field.id}
                    label={label}
                    isRequired={field.required}
                    controls={controls}
                    errors={errors}
                    isNew={field.id === newFieldId}
                    onNewComplete={clearNewField}
                    onBlur={markChecked}
                    settings={
                      <AdminFieldSettings
                        isRequired={field.required}
                        isRequiredFixed={field.id === LOCATION_FIELD_KEY}
                        onRequiredChange={(isRequired) =>
                          edit((current) =>
                            setFieldRequired(current, field.id, isRequired),
                          )
                        }
                      />
                    }
                    onDelete={() => remove(field.id)}
                  >
                    <AdminFieldBasics
                      field={field}
                      types={FORM_FIELD_TYPES}
                      takenTypes={takenTypes}
                      focusesType={field.id === retypedId}
                      onTypeFocused={() => setRetypedId(null)}
                      onLabelChange={(next) =>
                        edit((current) =>
                          updateFieldLabel(current, field.id, next),
                        )
                      }
                      onTypeChange={(type) => retype(field.id, type)}
                      onDescriptionChange={(description) =>
                        edit((current) =>
                          updateFieldDescription(
                            current,
                            field.id,
                            description || undefined,
                          ),
                        )
                      }
                    />
                    {field.fieldType === 'dropdown' ? (
                      <AdminChoicesEditor
                        initialChoices={field.options.map(
                          (option) => option.value,
                        )}
                        minChoices={2}
                        onChange={(choices) =>
                          updateSchema({
                            oneOf: choices.map((choice) => ({
                              const: choice,
                              title: choice,
                            })),
                          })
                        }
                      />
                    ) : ConfigComponent ? (
                      <ConfigComponent
                        field={field}
                        fieldSchema={getFieldSchema(form, field.id) ?? {}}
                        onUpdateJsonSchema={updateSchema}
                      />
                    ) : null}
                    {field.id === BUDGET_FIELD_KEY ? (
                      <p className="text-muted-foreground">
                        {t('decisions.processBuilder.budgetFieldDescription')}
                      </p>
                    ) : null}
                  </AdminFieldCard>
                );
              }}
            </Sortable>
          </Accordion>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button ref={addFieldRef} variant="outline" className="w-full">
                  <LuPlus aria-hidden />
                  {t('decisions.processBuilder.addFieldAction')}
                </Button>
              }
            />
            <DropdownMenuContent>
              <DropdownMenuItem disabled={hasCategory} onClick={addCategory}>
                <LuTags aria-hidden />
                {t('decisions.categoryLabel')}
                {hasCategory && <AlreadyAddedHint />}
              </DropdownMenuItem>
              {FORM_FIELD_TYPES.map((type) => {
                const Icon = getFieldIcon(type);
                const isTaken = takenTypes.includes(type);
                return (
                  <DropdownMenuItem
                    key={type}
                    disabled={isTaken}
                    onClick={() => add(type)}
                  >
                    <Icon aria-hidden />
                    {t(getFieldLabelKey(type))}
                    {isTaken && <AlreadyAddedHint />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  );
}

function AlreadyAddedHint() {
  const t = useTranslations('decisions.processBuilder');

  return (
    <span className="ms-auto text-muted-foreground">
      {t('fieldAlreadyAddedHint')}
    </span>
  );
}

/** A form has one location and one amount, each at its fixed key. */
function getAdminFieldId(fieldId: string, type: FieldType): string {
  return type === 'money' ? BUDGET_FIELD_KEY : getFieldIdForType(fieldId, type);
}

function withLocationRequired(
  form: ProposalTemplateSchema,
  id: string,
): ProposalTemplateSchema {
  return id === LOCATION_FIELD_KEY ? setFieldRequired(form, id, true) : form;
}

function withRenamed(
  members: ReadonlySet<string>,
  from: string,
  to: string,
): ReadonlySet<string> {
  return members.has(from)
    ? withMember(withMember(members, from, false), to, true)
    : members;
}

function withMember(
  members: ReadonlySet<string>,
  member: string,
  isMember: boolean,
): ReadonlySet<string> {
  const next = new Set(members);
  if (isMember) {
    next.add(member);
  } else {
    next.delete(member);
  }
  return next;
}
