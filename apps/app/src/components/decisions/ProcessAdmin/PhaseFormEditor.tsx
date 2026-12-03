'use client';

import { buildCategorySchema } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { CollapsibleConfigCard } from '@op/sense/CollapsibleConfigCard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Sortable } from '@op/sense/Sortable';
import { Switch } from '@op/sense/Switch';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { LuPlus, LuTags } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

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
  BUDGET_FIELD_KEY,
  CATEGORY_FIELD_KEY,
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
  promoteToBudget,
  removeField,
  renameField,
  reorderFields,
  setFieldRequired,
  updateFieldDescription,
  updateFieldLabel,
} from '../proposalTemplate';
import { addProperty, updateProperty } from '../templateUtils';
import { CategoryFieldCard } from './CategoryFieldCard';

const FORM_FIELD_TYPES: FieldType[] = [
  'short_text',
  'long_text',
  'dropdown',
  'money',
  'location',
];

const EMPTY_FORM: ProposalTemplateSchema = { type: 'object', properties: {} };

/** The process's categories, which a phase form's category field starts from. */
export interface CategorySettings {
  labels: string[];
  allowMultiple: boolean;
  requireSelection: boolean;
}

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
  // A field shows its errors once focus has left it, or from the start when it arrived broken.
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        getFormFields(form)
          .filter((field) => getFieldErrors(field).length > 0)
          .map((field) => field.id),
      ),
  );
  const [budgetAnnouncement, setBudgetAnnouncement] = useState('');
  // Promoting re-keys cards, which remounts them; focus follows the switch to its new card.
  const [focusSwitchOf, setFocusSwitchOf] = useState<string | null>(null);
  const clearFocusSwitch = useCallback(() => setFocusSwitchOf(null), []);
  const fields = getFormFields(form);
  const hasLocation = getFieldSchema(form, LOCATION_FIELD_KEY) !== undefined;
  const hasBudget = getFieldSchema(form, BUDGET_FIELD_KEY) !== undefined;
  const hasCategory = getFieldSchema(form, CATEGORY_FIELD_KEY) !== undefined;
  const titleLabel = t('decisions.processBuilder.proposalTitleLabel');
  const requiredLabel = t('decisions.processBuilder.requiredLabel');
  const optionalLabel = t('decisions.processBuilder.optionalLabel');
  const untitledLabel = t('decisions.processBuilder.untitledField');

  const edit = (
    update: (current: ProposalTemplateSchema) => ProposalTemplateSchema,
  ) => onFormChange(ensureTitleField(update(form), titleLabel));

  const add = (type: FieldType) => {
    const id =
      type === 'money' && !hasBudget
        ? BUDGET_FIELD_KEY
        : getFieldIdForType(createFieldId(), type);
    edit((current) =>
      withLocationRequired(addField(current, id, type, ''), id),
    );
    setExpandedIds((current) => withMember(current, id, true));
    setNewFieldId(id);
  };

  const addCategory = () => {
    const { labels, allowMultiple, requireSelection } = categorySettings;
    const schema = buildCategorySchema(labels.length > 0 ? labels : [''], {
      allowMultipleCategories: allowMultiple,
      requireCategorySelection: requireSelection,
    });
    edit((current) => {
      const added = addProperty(current, CATEGORY_FIELD_KEY, {
        ...schema,
        title: t('decisions.categoryLabel'),
      });
      return requireSelection
        ? setFieldRequired(added, CATEGORY_FIELD_KEY, true)
        : added;
    });
    setExpandedIds((current) => withMember(current, CATEGORY_FIELD_KEY, true));
  };

  const setCategoryOptions = (labels: string[]) =>
    edit((current) =>
      updateProperty(current, CATEGORY_FIELD_KEY, (schema) =>
        buildCategorySchema(labels, {
          allowMultipleCategories: categorySettings.allowMultiple,
          requireCategorySelection: (current.required ?? []).includes(
            CATEGORY_FIELD_KEY,
          ),
          existing: { ...schema },
        }),
      ),
    );

  const remove = (id: string) => {
    edit((current) => removeField(current, id));
    setCheckedIds((current) => withMember(current, id, false));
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

  const setBudget = (field: FieldView, isBudget: boolean) => {
    const label = field.label || untitledLabel;
    const freshId = createFieldId();
    const formerBudget = fields.find((item) => item.id === BUDGET_FIELD_KEY);
    const nextId = isBudget ? BUDGET_FIELD_KEY : freshId;
    edit((current) =>
      isBudget
        ? promoteToBudget(current, field.id, freshId)
        : renameField(current, BUDGET_FIELD_KEY, freshId),
    );
    rekey([
      [BUDGET_FIELD_KEY, freshId],
      [field.id, nextId],
    ]);
    setFocusSwitchOf(nextId);
    setNewFieldId(null);
    if (!isBudget) {
      setBudgetAnnouncement(
        t('decisions.processBuilder.budgetDemotedAnnouncement', {
          field: label,
        }),
      );
    } else if (formerBudget) {
      setBudgetAnnouncement(
        t('decisions.processBuilder.budgetMovedAnnouncement', {
          field: label,
          former: formerBudget.label || untitledLabel,
        }),
      );
    } else {
      setBudgetAnnouncement(
        t('decisions.processBuilder.budgetPromotedAnnouncement', {
          field: label,
        }),
      );
    }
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
      <CollapsibleConfigCard
        label={titleLabel}
        badgeLabel={requiredLabel}
        locked
      />
      {disabled ? (
        fields.map((field) => (
          <CollapsibleConfigCard
            key={field.id}
            label={field.label || untitledLabel}
            badgeLabel={field.required ? requiredLabel : optionalLabel}
            locked
          />
        ))
      ) : (
        <>
          <Sortable
            items={fields}
            onChange={reorder}
            dragTrigger="handle"
            getItemLabel={(field) => field.label || untitledLabel}
            className="gap-3"
            renderDragPreview={([field]) =>
              field ? <FieldCardDragPreview field={field} /> : null
            }
            renderDropIndicator={FieldCardDropIndicator}
            aria-label={t('decisions.processBuilder.formFieldsHeading')}
          >
            {(field, controls) =>
              field.id === CATEGORY_FIELD_KEY ? (
                <CategoryFieldCard
                  field={field}
                  errors={
                    checkedIds.has(field.id) ? getFieldErrors(field) : undefined
                  }
                  controls={controls}
                  isExpanded={expandedIds.has(field.id)}
                  onExpandedChange={(isExpanded) =>
                    setExpandedIds((current) =>
                      withMember(current, field.id, isExpanded),
                    )
                  }
                  onBlur={() =>
                    setCheckedIds((current) =>
                      withMember(current, field.id, true),
                    )
                  }
                  onOptionsChange={setCategoryOptions}
                  onRemove={() => remove(field.id)}
                />
              ) : (
                <FieldCard
                  field={field}
                  fieldSchema={getFieldSchema(form, field.id) ?? {}}
                  errors={
                    checkedIds.has(field.id) ? getFieldErrors(field) : undefined
                  }
                  controls={controls}
                  fieldTypes={FORM_FIELD_TYPES}
                  disabledTypes={
                    hasLocation && field.id !== LOCATION_FIELD_KEY
                      ? ['location']
                      : undefined
                  }
                  // Unhooked: the schema has no confidential flag yet.
                  offersConfidential
                  settings={
                    field.fieldType === 'money' && (
                      <BudgetSwitch
                        fieldId={field.id}
                        shouldFocus={field.id === focusSwitchOf}
                        onFocused={clearFocusSwitch}
                        onCheckedChange={(isBudget) =>
                          setBudget(field, isBudget)
                        }
                      />
                    )
                  }
                  isExpanded={expandedIds.has(field.id)}
                  onExpandedChange={(isExpanded) =>
                    setExpandedIds((current) =>
                      withMember(current, field.id, isExpanded),
                    )
                  }
                  isNew={field.id === newFieldId}
                  onNewComplete={() => setNewFieldId(null)}
                  onBlur={(id) =>
                    setCheckedIds((current) => withMember(current, id, true))
                  }
                  onRemove={remove}
                  onUpdateLabel={(id, label) =>
                    edit((current) => updateFieldLabel(current, id, label))
                  }
                  onUpdateDescription={(id, description) =>
                    edit((current) =>
                      updateFieldDescription(
                        current,
                        id,
                        description || undefined,
                      ),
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
                  onChangeFieldType={retype}
                />
              )
            }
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
              <DropdownMenuItem disabled={hasCategory} onClick={addCategory}>
                <LuTags aria-hidden />
                {t('decisions.categoryLabel')}
                {hasCategory && (
                  <span className="ms-auto text-muted-foreground">
                    {t('decisions.processBuilder.categoryAlreadyAddedHint')}
                  </span>
                )}
              </DropdownMenuItem>
              {FORM_FIELD_TYPES.map((type) => {
                const Icon = getFieldIcon(type);
                return (
                  <DropdownMenuItem
                    key={type}
                    disabled={type === 'location' && hasLocation}
                    onClick={() => add(type)}
                  >
                    <Icon aria-hidden />
                    {t(getFieldLabelKey(type))}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <p aria-live="polite" className="sr-only">
            {budgetAnnouncement}
          </p>
        </>
      )}
    </div>
  );
}

function BudgetSwitch({
  fieldId,
  shouldFocus,
  onFocused,
  onCheckedChange,
}: {
  fieldId: string;
  shouldFocus: boolean;
  onFocused: () => void;
  onCheckedChange: (isBudget: boolean) => void;
}) {
  const t = useTranslations('decisions.processBuilder');
  const switchRef = useRef<HTMLElement>(null);
  const switchId = useId();
  const hintId = useId();

  useEffect(() => {
    if (shouldFocus) {
      switchRef.current?.focus();
      onFocused();
    }
  }, [shouldFocus, onFocused]);

  return (
    <Field orientation="horizontal" className="w-auto">
      <Switch
        ref={switchRef}
        id={switchId}
        checked={fieldId === BUDGET_FIELD_KEY}
        onCheckedChange={onCheckedChange}
        aria-describedby={hintId}
      />
      <FieldContent>
        <FieldLabel htmlFor={switchId}>{t('useAsBudgetLabel')}</FieldLabel>
        <FieldDescription id={hintId}>
          {t('useAsBudgetDescription')}
        </FieldDescription>
      </FieldContent>
    </Field>
  );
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
