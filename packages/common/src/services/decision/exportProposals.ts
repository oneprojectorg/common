import { db, eq } from '@op/db/client';
import { processInstances } from '@op/db/schema';
import { Events, event } from '@op/events';
import { User } from '@op/supabase/lib';
import { permission } from 'access-zones';
import { randomUUID } from 'crypto';
import type { z } from 'zod';

import { NotFoundError, ValidationError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { seedExportRecord } from '../exports';
import { exportStatusCacheKey } from './exports';
import { getPhases } from './instancePhases';
import { isLegacyInstanceData } from './isLegacyInstance';
import type {
  ProposalExportReviewField,
  ProposalExportScope,
} from './schemas/proposalExportReviewFields';

type EventReviewField = NonNullable<
  z.infer<typeof Events.proposalExportRequested.schema>['reviewFields']
>[number];

// `never` unless the input and the event carry the same review field keys and
// value types (optionality is not compared), so the `event.send` below stops
// compiling when the two drift.
type ReviewFieldOfInputAndEvent = [
  Required<ProposalExportReviewField>,
  Required<EventReviewField>,
] extends [Required<EventReviewField>, Required<ProposalExportReviewField>]
  ? ProposalExportReviewField
  : never;

export interface ExportProposalsInput {
  processInstanceId: string;
  scope: ProposalExportScope;
  format: 'csv';
  /** Rubric fields the file adds as columns. Absent: every rubric field. */
  reviewFields?: ProposalExportReviewField[];
  /** One row per submitted review. Absent: one row per proposal. */
  includeReviews?: boolean;
  /** One row per source of a developed proposal. Absent: no source columns. */
  includeSources?: boolean;
  /** Field keys of the proposal's own columns. Absent: every column. */
  proposalFields?: string[];
}

export const exportProposals = async ({
  input,
  user,
}: {
  input: ExportProposalsInput;
  user: User;
}): Promise<{ exportId: string }> => {
  const { processInstanceId } = input;

  // Resolve the decision profile that owns the export. Authorization depends on
  // this profile. There is no organization lookup, because the export's storage
  // path uses the process instance, not the owning organization.
  //
  // A join on `profiles` would make the null `profileId` branch below
  // unrepresentable. It would also collapse "no such instance" and "instance
  // has no profile" into one miss that a caller cannot tell apart. This stays
  // as two lookups until we choose which error those callers see.
  const result = await db
    .select({
      id: processInstances.id,
      profileId: processInstances.profileId,
      instanceData: processInstances.instanceData,
    })
    .from(processInstances)
    .where(eq(processInstances.id, processInstanceId))
    .limit(1);

  if (!result[0]) {
    throw new NotFoundError('Process instance', processInstanceId);
  }

  const instance = result[0];
  const { profileId } = instance;

  if (!profileId) {
    throw new NotFoundError('Decision profile', processInstanceId);
  }

  // Check user permissions via profile
  await assertProfileAccess({
    user,
    profileId,
    permissions: [{ decisions: permission.ADMIN }],
  });

  await assertExportScopeInInstance({ instance, scope: input.scope });

  const exportId = randomUUID();

  // Seeded in full rather than as an id and a state: the status contract
  // requires `format`, so a partial record fails the first read instead of
  // answering it. This cache is the only store of export state — no table
  // stands behind it — so nothing else can supply what the seed omits.
  await seedExportRecord(exportStatusCacheKey(exportId), {
    exportId,
    processInstanceId: input.processInstanceId,
    userId: user.id,
    format: input.format,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });

  // Trigger workflow
  await event.send({
    name: Events.proposalExportRequested.name,
    data: {
      exportId,
      processInstanceId: input.processInstanceId,
      scope: input.scope,
      userId: user.id,
      format: input.format,
      reviewFields: input.reviewFields satisfies
        | ReviewFieldOfInputAndEvent[]
        | undefined,
      includeReviews: input.includeReviews,
      includeSources: input.includeSources,
      proposalFields: input.proposalFields,
    },
  });

  return {
    exportId,
  };
};

// `listProposals` reads an unknown phase id as an unreached phase and returns
// no rows, so without this check the admin gets an empty file. A legacy
// instance has no phase scoping: `listProposals` ignores the phase id there.
const assertExportScopeInInstance = async ({
  instance,
  scope,
}: {
  instance: { id: string; instanceData: unknown };
  scope: ProposalExportScope;
}) => {
  if (scope.type !== 'phase' || isLegacyInstanceData(instance.instanceData)) {
    return;
  }

  const phases = await getPhases({ instance });
  if (!phases.some((phase) => phase.phaseId === scope.phaseId)) {
    throw new ValidationError(
      'The phase to export is not a phase of this process',
      { phaseId: 'Not a phase of this process' },
    );
  }
};
