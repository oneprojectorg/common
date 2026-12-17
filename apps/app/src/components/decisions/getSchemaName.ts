import type { FormJsonSchema } from '@op/common/client';

/** The form schema's title, else `fallback`. */
export function getSchemaName({
  formSchema,
  fallback,
}: {
  formSchema: FormJsonSchema | null;
  fallback: string;
}): string {
  return formSchema?.title || fallback;
}
