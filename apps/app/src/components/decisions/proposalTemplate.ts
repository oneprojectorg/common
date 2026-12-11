/**
 * Proposal Template — JSON Schema utilities.
 *
 * Uses `ProposalTemplateSchema` from `@op/common`. Field ordering is stored as a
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
  type ProposalTemplateSchema,
  SYSTEM_FIELD_KEYS,
  buildCategorySchema,
  getMoneyFieldCurrency,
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

export type { ProposalTemplateSchema };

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

export interface CategorySettings {
  labels: string[];
  allowMultiple: boolean;
  requireSelection: boolean;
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

function withXFormat(
  schema: ProposalTemplateSchema,
  xFormat: string,
): ProposalTemplateSchema {
  return { ...schema, 'x-format': xFormat };
}

export function createFieldJsonSchema(type: FieldType): ProposalTemplateSchema {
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

function asSchema(def: unknown): ProposalTemplateSchema | undefined {
  if (typeof def === 'object' && def !== null) {
    return def as ProposalTemplateSchema;
  }
  return undefined;
}

export function getFieldOrder(template: ProposalTemplateSchema): string[] {
  return getPropertyOrder(template);
}

export function getFieldSchema(
  template: ProposalTemplateSchema,
  fieldId: string,
): ProposalTemplateSchema | undefined {
  // Use asSchema to handle legacy schemas where properties may not match
  // the XFormatPropertySchema type exactly.
  const props = template.properties;
  if (!props) {
    return undefined;
  }
  return asSchema(props[fieldId]);
}

export function hasBudgetField(
  template: ProposalTemplateSchema | undefined,
): boolean {
  return (
    template !== undefined &&
    getFieldSchema(template, BUDGET_FIELD_KEY) !== undefined
  );
}

export function getFieldType(
  template: ProposalTemplateSchema,
  fieldId: string,
): FieldType | undefined {
  const schema = getFieldSchema(template, fieldId);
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
  template: ProposalTemplateSchema,
  fieldId: string,
): string {
  return getPropertyLabel(template, fieldId);
}

export function getFieldDescription(
  template: ProposalTemplateSchema,
  fieldId: string,
): string | undefined {
  return getPropertyDescription(template, fieldId);
}

export function isFieldRequired(
  template: ProposalTemplateSchema,
  fieldId: string,
): boolean {
  return isPropertyRequired(template, fieldId);
}

export function getFieldOptions(
  template: ProposalTemplateSchema,
  fieldId: string,
): { id: string; value: string }[] {
  const schema = getFieldSchema(template, fieldId);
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
  template: ProposalTemplateSchema,
  fieldId: string,
): number | undefined {
  const schema = getFieldSchema(template, fieldId);
  return schema?.minimum;
}

export function getFieldMax(
  template: ProposalTemplateSchema,
  fieldId: string,
): number | undefined {
  const schema = getFieldSchema(template, fieldId);
  return schema?.maximum;
}

export function getFieldIsCurrency(
  template: ProposalTemplateSchema,
  fieldId: string,
): boolean {
  const schema = getFieldSchema(template, fieldId);
  return schema?.['x-format'] === 'money';
}

// ---------------------------------------------------------------------------
// Composite readers
// ---------------------------------------------------------------------------

export function getField(
  template: ProposalTemplateSchema,
  fieldId: string,
): FieldView | undefined {
  const fieldType = getFieldType(template, fieldId);
  if (!fieldType) {
    return undefined;
  }

  return {
    id: fieldId,
    fieldType,
    label: getFieldLabel(template, fieldId),
    description: getFieldDescription(template, fieldId),
    required: isFieldRequired(template, fieldId),
    options: getFieldOptions(template, fieldId),
    min: getFieldMin(template, fieldId),
    max: getFieldMax(template, fieldId),
    maxLength: getFieldSchema(template, fieldId)?.maxLength,
    isCurrency: getFieldIsCurrency(template, fieldId),
  };
}

/** The fields an admin edits: every field except the fixed title, category and budget. */
export function getEditableFields(
  template: ProposalTemplateSchema,
): FieldView[] {
  return getFields(template).filter(
    (field) => !SYSTEM_FIELD_KEYS.has(field.id),
  );
}

/** The fields the phase form editor lists: the editable ones, the budget and the category. */
export function getFormFields(
  template: ProposalTemplateSchema,
): FormFieldView[] {
  return getFieldOrder(template).flatMap((id): FormFieldView[] => {
    if (id === BUDGET_FIELD_KEY) {
      const budget = getBudgetField(template);
      return budget ? [budget] : [];
    }
    if (SYSTEM_FIELD_KEYS.has(id) && id !== CATEGORY_FIELD_KEY) {
      return [];
    }
    const field = getField(template, id);
    return field ? [field] : [];
  });
}

/** Reads the budget's money schema directly, as `getField` maps no type to `x-format: money`. */
function getBudgetField(
  template: ProposalTemplateSchema,
): BudgetFieldView | undefined {
  const schema = getFieldSchema(template, BUDGET_FIELD_KEY);
  if (schema?.['x-format'] !== 'money') {
    return undefined;
  }
  return {
    id: BUDGET_FIELD_KEY,
    fieldType: 'budget',
    label: getFieldLabel(template, BUDGET_FIELD_KEY),
    description: getFieldDescription(template, BUDGET_FIELD_KEY),
    required: isFieldRequired(template, BUDGET_FIELD_KEY),
    currency: getMoneyFieldCurrency(schema) ?? DEFAULT_MONEY_CURRENCY,
    max: schema.maximum,
  };
}

export function getFields(template: ProposalTemplateSchema): FieldView[] {
  const order = getFieldOrder(template);
  const fields: FieldView[] = [];
  for (const id of order) {
    const field = getField(template, id);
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

export function countFieldsWithErrors(
  template: ProposalTemplateSchema,
): number {
  return getFormFields(template).filter(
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
  template: ProposalTemplateSchema,
  fieldId: string,
  type: FieldType,
  label: string,
): ProposalTemplateSchema {
  const jsonSchema = { ...createFieldJsonSchema(type), title: label };
  return addProperty(template, fieldId, jsonSchema);
}

/** Adds the budget the way the old builder does: an amount in the default currency. */
export function addBudgetField(
  template: ProposalTemplateSchema,
  title: string,
): ProposalTemplateSchema {
  return addProperty(template, BUDGET_FIELD_KEY, {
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
  template: ProposalTemplateSchema,
  currency: string,
): ProposalTemplateSchema {
  return updateProperty(template, BUDGET_FIELD_KEY, (schema) => {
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
  template: ProposalTemplateSchema,
  max: number | undefined,
): ProposalTemplateSchema {
  return updateProperty(template, BUDGET_FIELD_KEY, (schema) => {
    const { maximum: previousMaximum, ...withoutMaximum } = schema;
    return max === undefined
      ? withoutMaximum
      : { ...withoutMaximum, maximum: max };
  });
}

export function removeField(
  template: ProposalTemplateSchema,
  fieldId: string,
): ProposalTemplateSchema {
  return removeProperty(template, fieldId);
}

export function reorderFields(
  template: ProposalTemplateSchema,
  newOrder: string[],
): ProposalTemplateSchema {
  return reorderProperties(template, newOrder);
}

export function updateFieldLabel(
  template: ProposalTemplateSchema,
  fieldId: string,
  label: string,
): ProposalTemplateSchema {
  return updatePropertyLabel(template, fieldId, label);
}

export function updateFieldDescription(
  template: ProposalTemplateSchema,
  fieldId: string,
  description: string | undefined,
): ProposalTemplateSchema {
  return updatePropertyDescription(template, fieldId, description);
}

export function changeFieldType(
  template: ProposalTemplateSchema,
  fieldId: string,
  newType: FieldType,
): ProposalTemplateSchema {
  return updateProperty(template, fieldId, (existing) => {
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
 * because those three dedicated ones already cover it.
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
  template: ProposalTemplateSchema,
  fromId: string,
  toId: string,
): ProposalTemplateSchema {
  return renameProperty(template, fromId, toId);
}

/** Adds the category with the process's choices, or one empty choice to fill in when it has none. */
export function addCategoryField(
  template: ProposalTemplateSchema,
  settings: CategorySettings,
  title: string,
): ProposalTemplateSchema {
  const added = addProperty(template, CATEGORY_FIELD_KEY, { title });
  return setCategoryOptions(
    setPropertyRequired(added, CATEGORY_FIELD_KEY, settings.requireSelection),
    settings.labels.length > 0 ? settings.labels : [''],
    settings.allowMultiple,
  );
}

/** Keeps whether the category takes one answer or several unless told otherwise. */
export function setCategoryOptions(
  template: ProposalTemplateSchema,
  labels: string[],
  allowMultiple?: boolean,
): ProposalTemplateSchema {
  return updateProperty(template, CATEGORY_FIELD_KEY, (schema) =>
    buildCategorySchema(
      labels.map((label) => label.trim()),
      {
        allowMultipleCategories: allowMultiple ?? schema.type === 'array',
        requireCategorySelection: isFieldRequired(template, CATEGORY_FIELD_KEY),
        existing: { ...schema },
      },
    ),
  );
}

export function isCategoryMultiple(template: ProposalTemplateSchema): boolean {
  return getFieldSchema(template, CATEGORY_FIELD_KEY)?.type === 'array';
}

export function setCategoryMultiple(
  template: ProposalTemplateSchema,
  allowMultiple: boolean,
): ProposalTemplateSchema {
  return setCategoryOptions(
    template,
    getCategoryLabels(template),
    allowMultiple,
  );
}

export function setFieldRequired(
  template: ProposalTemplateSchema,
  fieldId: string,
  required: boolean,
): ProposalTemplateSchema {
  const next = setPropertyRequired(template, fieldId, required);
  // A required multiple-choice category also needs its minItems rebuilt.
  return fieldId === CATEGORY_FIELD_KEY
    ? setCategoryOptions(next, getCategoryLabels(next))
    : next;
}

function getCategoryLabels(template: ProposalTemplateSchema): string[] {
  return getFieldOptions(template, CATEGORY_FIELD_KEY).map(
    (option) => option.value,
  );
}

// ---------------------------------------------------------------------------
// Locked field helpers
// ---------------------------------------------------------------------------

function createLockedFieldSchema(
  xFormat: string,
  title: string,
): ProposalTemplateSchema {
  return withXFormat({ type: 'string', title }, xFormat);
}

/** Adds the locked title field first when the template has none, and keeps it required. */
export function ensureTitleField(
  template: ProposalTemplateSchema,
  titleLabel: string,
): ProposalTemplateSchema {
  if (getFieldSchema(template, 'title')) {
    return isFieldRequired(template, 'title')
      ? template
      : setFieldRequired(template, 'title', true);
  }
  return {
    ...template,
    properties: {
      title: createLockedFieldSchema('short-text', titleLabel),
      ...template.properties,
    },
    'x-field-order': [
      'title',
      ...getFieldOrder(template).filter((id) => id !== 'title'),
    ],
    required: [
      'title',
      ...(template.required ?? []).filter((id) => id !== 'title'),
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
): ProposalTemplateSchema {
  const base: ProposalTemplateSchema = {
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
  template: ProposalTemplateSchema,
  options: {
    titleLabel: string;
    categoryLabel: string;
    categories?: { label: string }[];
    allowMultipleCategories?: boolean;
    /** When true, the category field is included in the template. Defaults to true. */
    requireCategorySelection?: boolean;
  },
): ProposalTemplateSchema {
  let result = template;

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

  // --- Ensure x-field-order contains every property key -------------------
  // System fields always lead in canonical order (title, category, budget).
  // Non-system fields preserve their existing relative order. Any property
  // key not yet in the order is appended at the end.
  const properties = result.properties ?? {};
  const order = getFieldOrder(result);

  const systemKeys = Array.from(SYSTEM_FIELD_KEYS);
  const systemSet = SYSTEM_FIELD_KEYS;

  // System fields present in properties, in canonical order
  const prefix = systemKeys.filter((k) => properties[k]);

  // Non-system fields: keep existing order, strip stale/system keys,
  // then append any property keys not yet present
  const rest = order.filter((k) => !systemSet.has(k) && properties[k]);
  const restSet = new Set(rest);
  for (const key of Object.keys(properties)) {
    if (!systemSet.has(key) && !restSet.has(key)) {
      rest.push(key);
    }
  }

  result = {
    ...result,
    'x-field-order': [...prefix, ...rest],
  };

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
