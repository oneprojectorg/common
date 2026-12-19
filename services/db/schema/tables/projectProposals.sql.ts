import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  pgTable,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { autoId, serviceRolePolicies, timestamps } from '../../helpers';
import { profiles } from './profiles.sql';
import { projects } from './projects.sql';
import { proposals } from './proposals.sql';

/**
 * A link from a project to a proposal of a decision process that it was made
 * from. A proposal has at most one live link, so it becomes one project.
 */
export const projectProposals = pgTable(
  'project_proposals',
  {
    id: autoId().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, {
        onDelete: 'cascade',
        onUpdate: 'cascade',
      }),
    processInstanceId: uuid('process_instance_id').notNull(),
    proposalId: uuid('proposal_id').notNull(),
    /**
     * The acting profile of the person who made the link. A record only. Null
     * when that profile is gone.
     */
    createdByProfileId: uuid('created_by_profile_id').references(
      () => profiles.id,
      { onDelete: 'set null' },
    ),
    ...timestamps,
  },
  (table) => [
    ...serviceRolePolicies,
    foreignKey({
      name: 'project_proposals_proposal_fkey',
      columns: [table.processInstanceId, table.proposalId],
      foreignColumns: [proposals.processInstanceId, proposals.id],
    })
      .onUpdate('cascade')
      .onDelete('cascade'),
    uniqueIndex('project_proposals_proposal_live_unique')
      .on(table.proposalId)
      .where(sql`${table.deletedAt} IS NULL`),
    index().on(table.projectId),
    index().on(table.processInstanceId),
  ],
);
