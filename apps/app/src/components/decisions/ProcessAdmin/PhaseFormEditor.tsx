'use client';

import type { ProcessNoun, XFormatPropertySchema } from '@op/common/client';
import { Accordion } from '@op/sense/Accordion';
import { Sortable } from '@op/sense/Sortable';
import { useCallback, useRef, useState } from 'react';
import { LuBanknote, LuTags } from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { FieldCardDropIndicator } from '../ProcessBuilder/stepContent/template/FieldCard';
import {
  getFieldConfigComponent,
  getFieldIcon,
  getFieldLabelKey,
} from '../ProcessBuilder/stepContent/template/fieldRegistry';
import {
  type FieldType,
  type FieldView,
  type FormFieldView,
  type CategorySettings,
  type FormJsonSchema,
  BUDGET_FIELD_KEY,
  CATEGORY_FIELD_KEY,
  addBudgetField,
  addCategoryField,
  addField,
  appendFormQuestions,
  changeFieldType,
  createFieldId,
  ensureTitleField,
  LOCATION_FIELD_KEY,
  getField,
  getFieldIdForType,
  getPhaseFieldErrors,
  getFieldOrder,
  getFieldSchema,
  getFormFields,
  hasBudgetField,
  removeField,
  renameField,
  reorderFields,
  setBudgetCurrency,
  setBudgetMaximum,
  setCategoryMultiple,
  setCategoryOptions,
  setFieldRequired,
  updateFieldDescription,
  updateFieldLabel,
} from '../proposalFormSchema';
import { updateProperty } from '../templateUtils';
import { AdminAddFieldMenu } from './AdminAddFieldMenu';
import { AdminChoicesEditor } from './AdminChoicesEditor';
import { AdminFieldBasics } from './AdminFieldBasics';
import {
  AdminFieldDragPreview,
  AdminFieldCard,
  AdminLockedField,
  type FieldDeleteBlock,
} from './AdminFieldCard';
import { AdminFieldSettings } from './AdminFieldSettings';
import { BudgetFieldCard } from './BudgetFieldCard';
import { CategoryFieldCard } from './CategoryFieldCard';
import { PhaseFormQuestionsDialog } from './PhaseFormQuestionsDialog';

/**
 * The types the menu adds. Text is one type: a new one is multi-line, with a
 * character limit in its settings. A saved single-line field keeps its own
 * type and data, and is named Text too.
 */
const FORM_FIELD_TYPES: FieldType[] = ['long_text', 'dropdown', 'location'];

const EMPTY_FORM: FormJsonSchema = { type: 'object', properties: {} };

const TITLE_FIELD_KEY = 'title';

export function PhaseFormEditor({
  processInstanceId,
  form = EMPTY_FORM,
  noun,
  budgetDeleteBlock,
  categorySettings,
  disabled,
  saveAttempt,
  onFormChange,
}: {
  processInstanceId: string;
  form?: FormJsonSchema;
  noun: ProcessNoun;
  budgetDeleteBlock?: FieldDeleteBlock;
  categorySettings: CategorySettings;
  disabled: boolean;
  saveAttempt: number;
  onFormChange: (form: FormJsonSchema) => void;
}) {
  const t = useTranslations();
  const addFieldRef = useRef<HTMLButtonElement>(null);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [newFieldId, setNewFieldId] = useState<string | null>(null);
  const clearNewField = useCallback(() => setNewFieldId(null), []);
  const [retypedId, setRetypedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [seenSaveAttempt, setSeenSaveAttempt] = useState(0);
  const fields = getFormFields(form);
  const titleLabel = t('decisions.processAdmin.titleFieldDefault', { noun });
  const titleField: FieldView = getField(form, TITLE_FIELD_KEY) ?? {
    id: TITLE_FIELD_KEY,
    fieldType: 'short_text',
    label: titleLabel,
    required: true,
    options: [],
    isCurrency: false,
    isMultipleChoice: false,
  };
  const titleErrors = checkedIds.has(TITLE_FIELD_KEY)
    ? getPhaseFieldErrors(titleField)
    : undefined;
  if (seenSaveAttempt !== saveAttempt) {
    const checked = [titleField, ...fields];
    setSeenSaveAttempt(saveAttempt);
    setCheckedIds(new Set(checked.map((field) => field.id)));
    setExpandedIds((current) =>
      checked.reduce(
        (next, field) =>
          getPhaseFieldErrors(field).length > 0
            ? withMember(next, field.id, true)
            : next,
        current,
      ),
    );
  }
  const hasLocation = getFieldSchema(form, LOCATION_FIELD_KEY) !== undefined;
  const hasBudget = hasBudgetField(form);
  const hasCategory = getFieldSchema(form, CATEGORY_FIELD_KEY) !== undefined;
  const takenTypes: FieldType[] = hasLocation ? ['location'] : [];
  const untitledLabel = t('decisions.processBuilder.untitledField');

  const edit = (update: (current: FormJsonSchema) => FormJsonSchema) =>
    onFormChange(update(ensureTitleField(form, titleLabel)));

  const add = (type: FieldType) => {
    const id = getFieldIdForType(createFieldId(), type);
    edit((current) =>
      withLocationRequired(addField(current, id, type, ''), id),
    );
    setExpandedIds((current) => withMember(current, id, true));
    setNewFieldId(id);
  };

  const typeOption = (type: FieldType) => ({
    id: type,
    icon: getFieldIcon(type),
    label: t(getTypeLabelKey(type)),
    isTaken: takenTypes.includes(type),
    onSelect: () => add(type),
  });

  const addBudget = () => {
    edit((current) =>
      addBudgetField(current, t('decisions.processAdmin.fieldTypeAmount')),
    );
    setExpandedIds((current) => withMember(current, BUDGET_FIELD_KEY, true));
    setNewFieldId(BUDGET_FIELD_KEY);
  };

  const addCategory = () => {
    edit((current) =>
      addCategoryField(current, categorySettings, t('decisions.categoryLabel')),
    );
    setExpandedIds((current) => withMember(current, CATEGORY_FIELD_KEY, true));
    setNewFieldId(CATEGORY_FIELD_KEY);
  };

  const appendQuestions = (source: FormJsonSchema) =>
    edit((current) => appendFormQuestions(current, source, categorySettings));

  const remove = (id: string) => {
    edit((current) => removeField(current, id));
    setCheckedIds((current) => withMember(current, id, false));
    addFieldRef.current?.focus();
  };

  const retype = (id: string, type: FieldType) => {
    const nextId = getFieldIdForType(id, type);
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

  const reorder = (items: FormFieldView[]) =>
    edit((current) => {
      const listed = new Set(items.map((item) => item.id));
      return reorderFields(current, [
        ...getFieldOrder(current).filter((id) => !listed.has(id)),
        ...items.map((item) => item.id),
      ]);
    });

  return (
    <div className="flex flex-col gap-3">
      {disabled ? (
        <>
          <AdminLockedField
            label={titleField.label || untitledLabel}
            isRequired
          />
          {fields.map((field) => (
            <AdminLockedField
              key={field.id}
              label={field.label || untitledLabel}
              isRequired={field.required}
            />
          ))}
        </>
      ) : (
        <>
          <Accordion
            multiple
            value={[...expandedIds]}
            onValueChange={(open) => setExpandedIds(new Set(open.map(String)))}
            className="gap-3"
          >
            <AdminFieldCard
              id={TITLE_FIELD_KEY}
              label={titleField.label || untitledLabel}
              isRequired
              pinnedLabel={t('decisions.processAdmin.titleFieldPinned')}
              errors={titleErrors}
              isNew={false}
              onNewComplete={clearNewField}
            >
              <AdminFieldBasics
                field={titleField}
                errors={titleErrors}
                lockedType={{
                  label: t('decisions.processBuilder.fieldTypeLabel'),
                  value: t('decisions.processAdmin.titleField'),
                  hint: t('decisions.processAdmin.titleFieldTypeHint', {
                    noun,
                  }),
                }}
                onLabelChange={(next) =>
                  edit((current) =>
                    updateFieldLabel(current, TITLE_FIELD_KEY, next),
                  )
                }
                onDescriptionChange={(description) =>
                  edit((current) =>
                    updateFieldDescription(
                      current,
                      TITLE_FIELD_KEY,
                      description || undefined,
                    ),
                  )
                }
              />
            </AdminFieldCard>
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
                  ? getPhaseFieldErrors(field)
                  : undefined;
                if (field.fieldType === 'budget') {
                  return (
                    <BudgetFieldCard
                      deleteBlock={budgetDeleteBlock}
                      field={field}
                      errors={errors}
                      controls={controls}
                      isNew={field.id === newFieldId}
                      onNewComplete={clearNewField}
                      onLabelChange={(next) =>
                        edit((current) =>
                          updateFieldLabel(current, field.id, next),
                        )
                      }
                      onDescriptionChange={(description) =>
                        edit((current) =>
                          updateFieldDescription(
                            current,
                            field.id,
                            description || undefined,
                          ),
                        )
                      }
                      onRequiredChange={(isRequired) =>
                        edit((current) =>
                          setFieldRequired(current, field.id, isRequired),
                        )
                      }
                      onCurrencyChange={(currency) =>
                        edit((current) => setBudgetCurrency(current, currency))
                      }
                      onMaxChange={(max) =>
                        edit((current) => setBudgetMaximum(current, max))
                      }
                      onRemove={() => remove(field.id)}
                    />
                  );
                }
                if (field.id === CATEGORY_FIELD_KEY) {
                  return (
                    <CategoryFieldCard
                      field={field}
                      errors={errors}
                      controls={controls}
                      isNew={field.id === newFieldId}
                      onNewComplete={clearNewField}
                      onOptionsChange={(labels) =>
                        edit((current) => setCategoryOptions(current, labels))
                      }
                      onRequiredChange={(isRequired) =>
                        edit((current) =>
                          setFieldRequired(current, field.id, isRequired),
                        )
                      }
                      onMultipleChoiceChange={(isMultipleChoice) =>
                        edit((current) =>
                          setCategoryMultiple(current, isMultipleChoice),
                        )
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
                      errors={errors}
                      type={{
                        label: t('decisions.processBuilder.fieldTypeLabel'),
                        value: field.fieldType,
                        options: getTypeOptions(field.fieldType),
                        getOptionLabel: (type) => t(getTypeLabelKey(type)),
                        taken: takenTypes,
                        focuses: field.id === retypedId,
                        onFocused: () => setRetypedId(null),
                        onChange: (type) => retype(field.id, type),
                      }}
                      onLabelChange={(next) =>
                        edit((current) =>
                          updateFieldLabel(current, field.id, next),
                        )
                      }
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
                        errors={errors}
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
                        saveTimeErrors={{ shown: errors }}
                        onUpdateJsonSchema={updateSchema}
                      />
                    ) : null}
                  </AdminFieldCard>
                );
              }}
            </Sortable>
          </Accordion>
          <AdminAddFieldMenu
            ref={addFieldRef}
            label={t('decisions.processAdmin.formAddField')}
            options={[
              typeOption('long_text'),
              {
                id: BUDGET_FIELD_KEY,
                icon: LuBanknote,
                label: t('decisions.processAdmin.fieldTypeAmount'),
                isTaken: hasBudget,
                onSelect: addBudget,
              },
              typeOption('dropdown'),
              {
                id: CATEGORY_FIELD_KEY,
                icon: LuTags,
                label: t('decisions.categoryLabel'),
                isTaken: hasCategory,
                onSelect: addCategory,
              },
              typeOption('location'),
            ]}
          />
          <PhaseFormQuestionsDialog
            processInstanceId={processInstanceId}
            form={form}
            onChoose={appendQuestions}
          />
        </>
      )}
    </div>
  );
}

/** A saved single-line field is offered its own type as Text, so the list never names Text twice. */
function getTypeOptions(current: FieldType): FieldType[] {
  return current === 'short_text'
    ? FORM_FIELD_TYPES.map((type) => (type === 'long_text' ? current : type))
    : FORM_FIELD_TYPES;
}

/** Admins see Text and Multiple choice; the old builder still says short/long text and Dropdown. */
function getTypeLabelKey(type: FieldType): TranslationKey {
  if (type === 'short_text' || type === 'long_text') {
    return 'decisions.processAdmin.fieldTypeText';
  }
  if (type === 'dropdown') {
    return 'decisions.processAdmin.fieldTypeMultipleChoice';
  }
  return getFieldLabelKey(type);
}

function withLocationRequired(
  form: FormJsonSchema,
  id: string,
): FormJsonSchema {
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
