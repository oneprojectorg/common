/**
 * Proposal Template — JSON Schema utilities.
 *
 * Uses `FormJsonSchema` from `@op/common`. Field ordering is stored as a
 * top-level `x-field-order` array. Per-field widget selection is driven by `x-format`
 * on each property (consumed by the renderer's FORMAT_REGISTRY).
 *
 * Generic JSON Schema operations are delegated to `templateUtils.ts`.
 * This file adds proposal-specific logic: field types, options, locked fields,
 * and category management.
 *
 * No separate uiSchema is stored — everything lives in the JSON Schema itself
 * via vendor extensions (`x-*` properties).
 */
import {
  DEFAULT_MONEY_CURRENCY,
  type FormJsonSchema,
  SYSTEM_FIELD_KEYS,
  buildCategorySchema,
  getMoneyFieldCurrency,
  getFormSchemaFieldOrder,
  parseSchemaOptions,
  schemaHasOptions,
} from '@op/common/client';

import type { TranslationKey } from '@/lib/i18n';

import {
  addProperty,
  getPropertyDescription,
  getPropertyLabel,
  getPropertyOrder,
  isPropertyRequired,
  removeProperty,
  renameProperty,
  reorderProperties,
  setPropertyRequired,
  updateProperty,
  updatePropertyDescription,
  updatePropertyLabel,
} from './templateUtils';

export type { FormJsonSchema };

export type FieldType = 'short_text' | 'long_text' | 'dropdown' | 'location';

/**
 * The fixed property key used for the single location field. Unlike other
 * dynamic fields (random ids), location uses a well-known key so the server
 * can project it onto the proposal profile's location relation and the
 * builder can enforce a single instance per template.
 */
export const LOCATION_FIELD_KEY = 'location';
/** Budget totals, sorting, exports and voting costs all read the amount stored at this key. */
export const BUDGET_FIELD_KEY = 'budget';

/** Category filters, category review and proposal links all read the field at this key. */
export const CATEGORY_FIELD_KEY = 'category';

/** Fields a form has at most one of, kept under their own key. */
const SINGLE_FIELD_KEYS = new Set([
  BUDGET_FIELD_KEY,
  CATEGORY_FIELD_KEY,
  LOCATION_FIELD_KEY,
]);

export interface CategorySettings {
  labels: string[];
}

export const DEFAULT_TEXT_FIELD_MAX_LENGTH: Record<
  Extract<FieldType, 'short_text' | 'long_text'>,
  number
> = {
  short_text: 500,
  long_text: 3000,
};

/**
 * Flat read-only view of a single field, derived from a proposal template.
 * Gives builder/renderer code a friendly object instead of requiring
 * multiple reader calls per field.
 */
export interface FieldView {
  id: string;
  fieldType: FieldType;
  label: string;
  description?: string;
  required: boolean;
  options: { id: string; value: string }[];
  min?: number;
  max?: number;
  maxLength?: number;
  isCurrency: boolean;
  isMultipleChoice: boolean;
}

/** The budget is an amount at a fixed key, not a field type an admin can pick. */
export interface BudgetFieldView {
  id: typeof BUDGET_FIELD_KEY;
  fieldType: 'budget';
  label: string;
  description?: string;
  required: boolean;
  currency: string;
  max?: number;
}

export type FormFieldView = FieldView | BudgetFieldView;

// ---------------------------------------------------------------------------
// x-format ↔ FieldType mapping
// ---------------------------------------------------------------------------

const X_FORMAT_TO_FIELD_TYPE: Record<string, FieldType> = {
  'short-text': 'short_text',
  'long-text': 'long_text',
  dropdown: 'dropdown',
  location: 'location',
};

// ---------------------------------------------------------------------------
// Field type → JSON Schema creator
// ---------------------------------------------------------------------------

function withXFormat(schema: FormJsonSchema, xFormat: string): FormJsonSchema {
  return { ...schema, 'x-format': xFormat };
}

export function createFieldJsonSchema(type: FieldType): FormJsonSchema {
  switch (type) {
    case 'short_text':
      return withXFormat(
        {
          type: 'string',
          maxLength: DEFAULT_TEXT_FIELD_MAX_LENGTH.short_text,
        },
        'short-text',
      );
    case 'long_text':
      return withXFormat(
        {
          type: 'string',
          maxLength: DEFAULT_TEXT_FIELD_MAX_LENGTH.long_text,
        },
        'long-text',
      );
    case 'dropdown':
      return withXFormat(
        {
          type: 'string',
          oneOf: [
            { const: 'Option 1', title: 'Option 1' },
            { const: 'Option 2', title: 'Option 2' },
          ],
        },
        'dropdown',
      );
    case 'location':
      // `additionalProperties` is intentionally left unset so an `address`
      // string can be added later without a schema migration.
      return withXFormat(
        {
          type: 'object',
          properties: {
            lat: { type: 'number', minimum: -90, maximum: 90 },
            lng: { type: 'number', minimum: -180, maximum: 180 },
          },
          required: ['lat', 'lng'],
        },
        'location',
      );
  }
}

// ---------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------

function asSchema(def: unknown): FormJsonSchema | undefined {
  if (typeof def === 'object' && def !== null) {
    return def as FormJsonSchema;
  }
  return undefined;
}

export function getFieldOrder(formSchema: FormJsonSchema): string[] {
  return getPropertyOrder(formSchema);
}

export function getFieldSchema(
  formSchema: FormJsonSchema,
  fieldId: string,
): FormJsonSchema | undefined {
  // Use asSchema to handle legacy schemas where properties may not match
  // the XFormatPropertySchema type exactly.
  const props = formSchema.properties;
  if (!props) {
    return undefined;
  }
  return asSchema(props[fieldId]);
}

export function hasBudgetField(
  formSchema: FormJsonSchema | undefined,
): boolean {
  return (
    formSchema !== undefined &&
    getFieldSchema(formSchema, BUDGET_FIELD_KEY) !== undefined
  );
}

export function getFieldType(
  formSchema: FormJsonSchema,
  fieldId: string,
): FieldType | undefined {
  const schema = getFieldSchema(formSchema, fieldId);
  if (!schema) {
    return undefined;
  }
  const xFormat = schema['x-format'] as string | undefined;
  if (!xFormat) {
    return undefined;
  }
  return X_FORMAT_TO_FIELD_TYPE[xFormat];
}

export function getFieldLabel(
  formSchema: FormJsonSchema,
  fieldId: string,
): string {
  return getPropertyLabel(formSchema, fieldId);
}

export function getFieldDescription(
  formSchema: FormJsonSchema,
  fieldId: string,
): string | undefined {
  return getPropertyDescription(formSchema, fieldId);
}

export function isFieldRequired(
  formSchema: FormJsonSchema,
  fieldId: string,
): boolean {
  return isPropertyRequired(formSchema, fieldId);
}

export function getFieldOptions(
  formSchema: FormJsonSchema,
  fieldId: string,
): { id: string; value: string }[] {
  const schema = getFieldSchema(formSchema, fieldId);
  if (!schema) {
    return [];
  }

  // Option-bearing shapes (dropdown, multi-select category) are detected by
  // parseSchemaOptions, which reads oneOf / items.oneOf / enum and returns []
  // for everything else — so no type gate is needed here.
  return parseSchemaOptions(schema).map((opt, i) => ({
    id: `${fieldId}-opt-${i}`,
    value: String(opt.value),
  }));
}

export { schemaHasOptions };

export function getFieldMin(
  formSchema: FormJsonSchema,
  fieldId: string,
): number | undefined {
  const schema = getFieldSchema(formSchema, fieldId);
  return schema?.minimum;
}

export function getFieldMax(
  formSchema: FormJsonSchema,
  fieldId: string,
): number | undefined {
  const schema = getFieldSchema(formSchema, fieldId);
  return schema?.maximum;
}

export function getFieldIsCurrency(
  formSchema: FormJsonSchema,
  fieldId: string,
): boolean {
  const schema = getFieldSchema(formSchema, fieldId);
  return schema?.['x-format'] === 'money';
}

// ---------------------------------------------------------------------------
// Composite readers
// ---------------------------------------------------------------------------

export function getField(
  formSchema: FormJsonSchema,
  fieldId: string,
): FieldView | undefined {
  const fieldType = getFieldType(formSchema, fieldId);
  if (!fieldType) {
    return undefined;
  }

  return {
    id: fieldId,
    fieldType,
    label: getFieldLabel(formSchema, fieldId),
    description: getFieldDescription(formSchema, fieldId),
    required: isFieldRequired(formSchema, fieldId),
    options: getFieldOptions(formSchema, fieldId),
    min: getFieldMin(formSchema, fieldId),
    max: getFieldMax(formSchema, fieldId),
    maxLength: getFieldSchema(formSchema, fieldId)?.maxLength,
    isCurrency: getFieldIsCurrency(formSchema, fieldId),
    isMultipleChoice: getFieldSchema(formSchema, fieldId)?.type === 'array',
  };
}

/** The fields an admin edits: every field except the fixed title, category and budget. */
export function getEditableFields(formSchema: FormJsonSchema): FieldView[] {
  return getFields(formSchema).filter(
    (field) => !SYSTEM_FIELD_KEYS.has(field.id),
  );
}

/** The fields the phase form editor lists: the editable ones, the budget and the category. */
export function getFormFields(formSchema: FormJsonSchema): FormFieldView[] {
  return getFormSchemaFieldOrder(formSchema).all.flatMap(
    (id): FormFieldView[] => {
      if (id === BUDGET_FIELD_KEY) {
        const budget = getBudgetField(formSchema);
        return budget ? [budget] : [];
      }
      if (SYSTEM_FIELD_KEYS.has(id) && id !== CATEGORY_FIELD_KEY) {
        return [];
      }
      const field = getField(formSchema, id);
      return field ? [field] : [];
    },
  );
}

/** Reads the budget's money schema directly, as `getField` maps no type to `x-format: money`. */
function getBudgetField(
  formSchema: FormJsonSchema,
): BudgetFieldView | undefined {
  const schema = getFieldSchema(formSchema, BUDGET_FIELD_KEY);
  if (schema?.['x-format'] !== 'money') {
    return undefined;
  }
  return {
    id: BUDGET_FIELD_KEY,
    fieldType: 'budget',
    label: getFieldLabel(formSchema, BUDGET_FIELD_KEY),
    description: getFieldDescription(formSchema, BUDGET_FIELD_KEY),
    required: isFieldRequired(formSchema, BUDGET_FIELD_KEY),
    currency: getMoneyFieldCurrency(schema) ?? DEFAULT_MONEY_CURRENCY,
    max: schema.maximum,
  };
}

export function getFields(formSchema: FormJsonSchema): FieldView[] {
  const order = getFieldOrder(formSchema);
  const fields: FieldView[] = [];
  for (const id of order) {
    const field = getField(formSchema, id);
    if (field) {
      fields.push(field);
    }
  }
  return fields;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Returns translation keys for validation errors on a field.
 * Pass each key through `t()` in the UI layer.
 */
export function getFieldErrors(field: FormFieldView): TranslationKey[] {
  // Typed, not `string[]`: these keys are pushed rather than passed to `t()`,
  // so the compiler is the only thing that notices when one is renamed.
  const errors: TranslationKey[] = [];

  // The category's name isn't edited in the form, so a blank one can't be fixed there.
  if (!field.label.trim() && field.id !== CATEGORY_FIELD_KEY) {
    errors.push('decisions.processBuilder.fieldLabelRequiredError');
  }

  if (field.fieldType === 'budget') {
    return errors;
  }

  if (field.id === CATEGORY_FIELD_KEY) {
    if (field.options.length === 0) {
      errors.push('decisions.processBuilder.categoryOptionsRequiredError');
    }
    // Submissions match one choice exactly, so two with the same name make both unpickable.
    if (getDuplicateNames(field.options.map((o) => o.value)).size > 0) {
      errors.push('decisions.processBuilder.categoryOptionsDuplicateError');
    }
  } else if (field.fieldType === 'dropdown' && field.options.length < 2) {
    errors.push('decisions.processBuilder.optionsMinimumError');
  }

  if (field.fieldType === 'dropdown') {
    if (field.options.some((o) => !o.value.trim())) {
      errors.push('decisions.processBuilder.optionsEmptyError');
    }
  }

  return errors;
}

/** How category names are compared: case and surrounding space don't count. */
export function normalizeChoiceName(value: string): string {
  return value.trim().toLowerCase();
}

/** The normalised names that more than one choice uses, blank ones aside. */
export function getDuplicateNames(values: string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    const name = normalizeChoiceName(value);
    if (name && seen.has(name)) {
      duplicates.add(name);
    }
    seen.add(name);
  }
  return duplicates;
}

/** `getFieldErrors` plus the setting checks of the phase admin, which the old builder does not make. */
export function getPhaseFieldErrors(field: FormFieldView): TranslationKey[] {
  const errors = getFieldErrors(field);
  if (
    field.fieldType === 'budget' &&
    field.max !== undefined &&
    !(field.max >= 1)
  ) {
    errors.push('decisions.processBuilder.budgetMaximumInvalidError');
  }
  if (
    (field.fieldType === 'short_text' || field.fieldType === 'long_text') &&
    field.maxLength !== undefined &&
    !(Number.isInteger(field.maxLength) && field.maxLength >= 1)
  ) {
    errors.push('decisions.processBuilder.characterLimitInvalidError');
  }
  return errors;
}

export function countFieldsWithErrors(formSchema: FormJsonSchema): number {
  const title = getField(formSchema, 'title');
  return [...(title ? [title] : []), ...getFormFields(formSchema)].filter(
    (field) => getPhaseFieldErrors(field).length > 0,
  ).length;
}

// ---------------------------------------------------------------------------
// Immutable mutators — each returns a new template
// ---------------------------------------------------------------------------

export function createFieldId(): string {
  return crypto.randomUUID().slice(0, 8);
}

/**
 * The property key a field must use once it is a given type.
 *
 * A field becoming a location takes `LOCATION_FIELD_KEY`, and one leaving the
 * type hands it back and gets a fresh id. The CSV export addresses the
 * location field by that literal key rather than by its x-format — see
 * `renameField` for what breaks in each direction if the key doesn't follow.
 */
export function getFieldIdForType(fieldId: string, type: FieldType): string {
  if (type === 'location') {
    return LOCATION_FIELD_KEY;
  }
  if (fieldId === LOCATION_FIELD_KEY) {
    return createFieldId();
  }
  return fieldId;
}

export function addField(
  formSchema: FormJsonSchema,
  fieldId: string,
  type: FieldType,
  label: string,
): FormJsonSchema {
  const jsonSchema = { ...createFieldJsonSchema(type), title: label };
  return addProperty(formSchema, fieldId, jsonSchema);
}

/** Adds the budget the way the old builder does: an amount in the default currency. */
export function addBudgetField(
  formSchema: FormJsonSchema,
  title: string,
): FormJsonSchema {
  return addProperty(formSchema, BUDGET_FIELD_KEY, {
    type: 'object',
    title,
    'x-format': 'money',
    properties: {
      amount: { type: 'number' },
      currency: { type: 'string', default: DEFAULT_MONEY_CURRENCY },
    },
  });
}

/** Keeps the currency as its schema's default, which participants' answers start from. */
export function setBudgetCurrency(
  formSchema: FormJsonSchema,
  currency: string,
): FormJsonSchema {
  return updateProperty(formSchema, BUDGET_FIELD_KEY, (schema) => {
    const properties = schema.properties ?? {};
    const existing = properties.currency;
    return {
      ...schema,
      properties: {
        ...properties,
        currency: {
          ...(typeof existing === 'object' ? existing : {}),
          type: 'string',
          default: currency,
        },
      },
    };
  });
}

export function setBudgetMaximum(
  formSchema: FormJsonSchema,
  max: number | undefined,
): FormJsonSchema {
  return updateProperty(formSchema, BUDGET_FIELD_KEY, (schema) => {
    const { maximum: previousMaximum, ...withoutMaximum } = schema;
    return max === undefined
      ? withoutMaximum
      : { ...withoutMaximum, maximum: max };
  });
}

export function removeField(
  formSchema: FormJsonSchema,
  fieldId: string,
): FormJsonSchema {
  return removeProperty(formSchema, fieldId);
}

export function reorderFields(
  formSchema: FormJsonSchema,
  newOrder: string[],
): FormJsonSchema {
  return reorderProperties(formSchema, newOrder);
}

/** Reorders the given fields among their own places, leaving every other field where it is. */
export function reorderEditableFields(
  formSchema: FormJsonSchema,
  editableIds: string[],
): FormJsonSchema {
  const editable = new Set(editableIds);
  let next = 0;
  const order = getFieldOrder(formSchema).map((id) =>
    editable.has(id) ? (editableIds[next++] ?? id) : id,
  );
  return reorderFields(formSchema, [...order, ...editableIds.slice(next)]);
}

export function updateFieldLabel(
  formSchema: FormJsonSchema,
  fieldId: string,
  label: string,
): FormJsonSchema {
  return updatePropertyLabel(formSchema, fieldId, label);
}

export function updateFieldDescription(
  formSchema: FormJsonSchema,
  fieldId: string,
  description: string | undefined,
): FormJsonSchema {
  return updatePropertyDescription(formSchema, fieldId, description);
}

export function changeFieldType(
  formSchema: FormJsonSchema,
  fieldId: string,
  newType: FieldType,
): FormJsonSchema {
  return updateProperty(formSchema, fieldId, (existing) => {
    const fresh = createFieldJsonSchema(newType);
    return {
      ...fresh,
      title: existing.title,
      ...(existing.description ? { description: existing.description } : {}),
      // Carry forward dropdown options so switching away and back doesn't lose
      // them. Only string-valued types can round-trip `oneOf` — location stores
      // an object, and a leftover `oneOf` of string consts there rejects every
      // value the field collects.
      ...(existing.oneOf && fresh.type === 'string'
        ? { oneOf: existing.oneOf }
        : {}),
    };
  });
}

/**
 * Move a field to a new key, preserving its schema, order and required flag.
 *
 * Only the location field needs this, because the codebase identifies it two
 * different ways. Most callers scan for the `location` x-format and don't care
 * what the property is called (`templateCollectsLocation`,
 * `getLocationFieldMapView`, `assembleProposalData`). The CSV export instead
 * addresses it by the literal `location` property key, in three places: it
 * fills the Address/Latitude/Longitude columns from `proposalData.location`,
 * it lists `location` in `OVERRIDABLE_FIELD_KEYS` so a live edit can override
 * the stored snapshot, and it excludes `location` from the per-field columns
 * because those dedicated ones already cover it.
 *
 * So the key has to follow the type, both ways. A field retyped *to* location
 * that kept its generated id would export blank Address/Lat/Lng — the export
 * looks under `location` and finds nothing — plus a stray extra column. A
 * field retyped *away* from location that kept the `location` key would be
 * dropped from the export entirely, since that key is filtered out of the
 * per-field columns.
 *
 * Nothing else breaks in either case, which is what makes it easy to miss:
 * the editor, submit validation and the map view all key off x-format and
 * carry on working.
 */
export function renameField(
  formSchema: FormJsonSchema,
  fromId: string,
  toId: string,
): FormJsonSchema {
  return renameProperty(formSchema, fromId, toId);
}

/** Adds a required single-answer category with the process's choices, or one empty choice to fill in when it has none. */
export function addCategoryField(
  formSchema: FormJsonSchema,
  settings: CategorySettings,
  title: string,
): FormJsonSchema {
  const added = addProperty(formSchema, CATEGORY_FIELD_KEY, { title });
  return setCategoryOptions(
    setPropertyRequired(added, CATEGORY_FIELD_KEY, true),
    settings.labels.length > 0 ? settings.labels : [''],
    false,
  );
}

/** Keeps whether the category takes one answer or several unless told otherwise. */
export function setCategoryOptions(
  formSchema: FormJsonSchema,
  labels: string[],
  allowMultiple?: boolean,
): FormJsonSchema {
  return updateProperty(formSchema, CATEGORY_FIELD_KEY, (schema) =>
    buildCategorySchema(
      labels.map((label) => label.trim()),
      {
        allowMultipleCategories: allowMultiple ?? schema.type === 'array',
        requireCategorySelection: isFieldRequired(
          formSchema,
          CATEGORY_FIELD_KEY,
        ),
        existing: { ...schema },
      },
    ),
  );
}

export function setCategoryMultiple(
  formSchema: FormJsonSchema,
  allowMultiple: boolean,
): FormJsonSchema {
  return setCategoryOptions(
    formSchema,
    getCategoryLabels(formSchema),
    allowMultiple,
  );
}

export function setFieldRequired(
  formSchema: FormJsonSchema,
  fieldId: string,
  required: boolean,
): FormJsonSchema {
  const next = setPropertyRequired(formSchema, fieldId, required);
  // A required multiple-choice category also needs its minItems rebuilt.
  return fieldId === CATEGORY_FIELD_KEY
    ? setCategoryOptions(next, getCategoryLabels(next))
    : next;
}

/** The questions of another form that `appendFormQuestions` adds: all but a budget, category or location this form already has. */
export function getQuestionsToAdd(
  formSchema: FormJsonSchema,
  source: FormJsonSchema,
): FormFieldView[] {
  return getFormFields(source).filter(
    (field) =>
      !SINGLE_FIELD_KEYS.has(field.id) || !getFieldSchema(formSchema, field.id),
  );
}

/**
 * Adds another form's questions after this form's own. The title stays this
 * form's, a copied category takes this process's choices, and every other
 * question gets a new id.
 */
export function appendFormQuestions(
  formSchema: FormJsonSchema,
  source: FormJsonSchema,
  categorySettings: CategorySettings,
  createId: () => string = createFieldId,
): FormJsonSchema {
  let next = formSchema;
  for (const field of getQuestionsToAdd(formSchema, source)) {
    const schema = source.properties?.[field.id];
    if (!schema) {
      continue;
    }
    const id = SINGLE_FIELD_KEYS.has(field.id) ? field.id : createId();
    const added =
      id === CATEGORY_FIELD_KEY
        ? setCategoryMultiple(
            addCategoryField(next, categorySettings, field.label),
            schema.type === 'array',
          )
        : addProperty(next, id, schema);
    next = setFieldRequired(added, id, field.required);
  }
  return next;
}

function getCategoryLabels(formSchema: FormJsonSchema): string[] {
  return getFieldOptions(formSchema, CATEGORY_FIELD_KEY).map(
    (option) => option.value,
  );
}

// ---------------------------------------------------------------------------
// Locked field helpers
// ---------------------------------------------------------------------------

function createLockedFieldSchema(
  xFormat: string,
  title: string,
): FormJsonSchema {
  return withXFormat({ type: 'string', title }, xFormat);
}

/** Adds the locked title field first when the template has none, and keeps it required. */
export function ensureTitleField(
  formSchema: FormJsonSchema,
  titleLabel: string,
): FormJsonSchema {
  if (getFieldSchema(formSchema, 'title')) {
    return isFieldRequired(formSchema, 'title')
      ? formSchema
      : setFieldRequired(formSchema, 'title', true);
  }
  return {
    ...formSchema,
    properties: {
      title: createLockedFieldSchema('short-text', titleLabel),
      ...formSchema.properties,
    },
    'x-field-order': [
      'title',
      ...getFieldOrder(formSchema).filter((id) => id !== 'title'),
    ],
    required: [
      'title',
      ...(formSchema.required ?? []).filter((id) => id !== 'title'),
    ],
  };
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Creates a default template with a locked "proposal title" field
 * and a single "proposal summary" long-text field.
 * Labels must be passed in so they can be translated by the caller.
 */
export function createDefaultTemplate(
  summaryLabel: string,
  titleLabel: string,
): FormJsonSchema {
  const base: FormJsonSchema = {
    type: 'object',
    properties: {
      title: createLockedFieldSchema('short-text', titleLabel),
    },
  };
  const withSummary = addField(base, 'summary', 'long_text', summaryLabel);
  return setFieldRequired(withSummary, 'summary', true);
}

/**
 * Ensures locked system fields (title, category) exist in the
 * template schema and that `x-field-order` and `required` are
 * consistent with the current properties.
 *
 * Call this when hydrating a saved template to handle backward
 * compatibility with templates created before locked fields were
 * stored in the schema.
 *
 * When `categories` are provided, the category field's `oneOf` options
 * are always synced to match the current config — this keeps the
 * template self-contained even when categories change outside the
 * template editor.
 */
export function ensureLockedFields(
  formSchema: FormJsonSchema,
  options: {
    titleLabel: string;
    categoryLabel: string;
    categories?: { label: string }[];
    allowMultipleCategories?: boolean;
    /** When true, the category field is included in the template. Defaults to true. */
    requireCategorySelection?: boolean;
  },
): FormJsonSchema {
  let result = formSchema;

  // Ensure title exists
  if (!getFieldSchema(result, 'title')) {
    result = {
      ...result,
      properties: {
        ...result.properties,
        title: createLockedFieldSchema('short-text', options.titleLabel),
      },
    };
  }

  // Sync category field with categories config
  const hasCategories = (options.categories ?? []).length > 0;
  if (hasCategories) {
    const categoryLabels = (options.categories ?? []).map((c) => c.label);
    const existing = getFieldSchema(result, CATEGORY_FIELD_KEY);
    const categorySchema = buildCategorySchema(categoryLabels, {
      allowMultipleCategories: options.allowMultipleCategories,
      requireCategorySelection: options.requireCategorySelection,
      existing: existing ?? {},
    });
    // Preserve existing title or fall back to the configured label
    categorySchema.title =
      (existing?.title as string | undefined) ?? options.categoryLabel;

    result = {
      ...result,
      properties: {
        ...result.properties,
        category: categorySchema,
      },
    };
  } else if (getFieldSchema(result, CATEGORY_FIELD_KEY)) {
    const { category: _, ...restProps } = result.properties ?? {};
    result = { ...result, properties: restProps };
  }

  result = {
    ...result,
    'x-field-order': getFormSchemaFieldOrder(result).all,
  };

  const properties = result.properties ?? {};
  // --- Ensure required includes title; category only when requireCategorySelection is on ---
  const currentRequired = new Set(result.required ?? []);
  currentRequired.add('title');
  if (properties.category && options.requireCategorySelection) {
    currentRequired.add(CATEGORY_FIELD_KEY);
  } else {
    currentRequired.delete(CATEGORY_FIELD_KEY);
  }
  // The location field is always required when present
  if (properties[LOCATION_FIELD_KEY]) {
    currentRequired.add(LOCATION_FIELD_KEY);
  }
  result = {
    ...result,
    required: [...currentRequired],
  };

  return result;
}
