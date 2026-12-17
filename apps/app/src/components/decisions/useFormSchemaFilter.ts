'use client';

import {
  type FormSchemaFilter,
  type FormSchemaFilterField,
  formSchemaFilterSchema,
} from '@op/common/client';
import { parseAsJson, useQueryState } from 'nuqs';
import { useCallback, useDeferredValue, useMemo } from 'react';

/**
 * A form schema filter held in one URL param. Keys and values that `fields`
 * do not have are dropped; while `fields` is undefined the filter is empty and
 * `isResolved` is false when the URL holds a filter.
 */
export const useFormSchemaFilter = ({
  urlKey,
  fields,
}: {
  urlKey: string;
  fields: FormSchemaFilterField[] | undefined;
}) => {
  const [filterParam, setFilterParam] = useQueryState(
    urlKey,
    parseAsJson(formSchemaFilterSchema),
  );

  const filter = useMemo(
    () =>
      filterParam && fields ? keepKnownSelections(filterParam, fields) : {},
    [filterParam, fields],
  );

  // Deferred, or each change suspends the list and focus leaves the sheet.
  const appliedFilter = useDeferredValue(filter);

  const setFilter = useCallback(
    (next: FormSchemaFilter) => {
      setFilterParam(Object.keys(next).length > 0 ? next : null);
    },
    [setFilterParam],
  );

  const clearFilter = useCallback(() => {
    setFilterParam(null);
  }, [setFilterParam]);

  return {
    filter,
    appliedFilter,
    setFilter,
    clearFilter,
    activeFilterCount: countSelectedValues(filter),
    isResolved: !filterParam || fields !== undefined,
  };
};

export function countSelectedValues(filter: FormSchemaFilter): number {
  return Object.values(filter).reduce(
    (total, values) => total + values.length,
    0,
  );
}

function keepKnownSelections(
  filter: FormSchemaFilter,
  fields: FormSchemaFilterField[],
): FormSchemaFilter {
  const known: FormSchemaFilter = {};
  for (const field of fields) {
    const values = (filter[field.key] ?? []).filter((value) =>
      field.options.some((option) => option.value === value),
    );
    if (values.length > 0) {
      known[field.key] = values;
    }
  }
  return known;
}
