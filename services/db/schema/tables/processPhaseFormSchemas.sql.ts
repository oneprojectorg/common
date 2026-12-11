import { sql } from 'drizzle-orm';
import {
  index,
  pgEnum,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import { enumToPgEnum, serviceRolePolicies } from '../../helpers';
import { formSchemas } from './formSchemas.sql';
import { processPhases } from './processPhases.sql';

export enum ProcessPhaseFormSchemaType {
  PROPOSAL = 'proposal',
  REVIEW = 'review',
}

export const processPhaseFormSchemaTypeEnum = pgEnum(
  'decision_process_phase_form_schema_type',
  enumToPgEnum(ProcessPhaseFormSchemaType),
);

/**
 * A row means: new data of `type` can be created in the phase under the form.
 */
export const processPhaseFormSchemas = pgTable(
  'decision_process_phase_form_schemas',
  {
    processPhaseId: uuid('process_phase_id')
      .notNull()
      .references(() => processPhases.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),

    formSchemaId: uuid('form_schema_id')
      .notNull()
      .references(() => formSchemas.id, {
        onUpdate: 'cascade',
        onDelete: 'cascade',
      }),

    type: processPhaseFormSchemaTypeEnum('type').notNull(),

    createdAt: timestamp({
      withTimezone: true,
      mode: 'string',
    }).default(sql`(now() AT TIME ZONE 'utc'::text)`),
  },
  (table) => [
    ...serviceRolePolicies,
    primaryKey({ columns: [table.processPhaseId, table.formSchemaId] }),
    index().on(table.formSchemaId),
  ],
);

export type ProcessPhaseFormSchema =
  typeof processPhaseFormSchemas.$inferSelect;
