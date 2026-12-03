import { z } from 'zod';

import { schemaRefSchema } from '../../../schemaMapping/schema';
import { instancePhaseRefSchema } from './instance';

export const getPhaseFormSchemasInputSchema = instancePhaseRefSchema.extend({
  type: schemaRefSchema.shape.type.extract(['proposal']),
});

export type GetPhaseFormSchemasInput = z.infer<
  typeof getPhaseFormSchemasInputSchema
>;
