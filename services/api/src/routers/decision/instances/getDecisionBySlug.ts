import {
  Channels,
  fromDecisionBitField,
  getDecisionBySlug,
  getProfileAccessRoles,
} from '@op/common';
import { collapseRoles } from 'access-zones';
import { z } from 'zod';

import { decisionProfileWithPhasesEncoder } from '../../../encoders/decision';
import { openProcedure, router } from '../../../trpcFactory';

const inputSchema = z.object({
  slug: z.string().min(1, 'Slug cannot be empty'),
});

export const getDecisionBySlugRouter = router({
  getDecisionBySlug: openProcedure({
    rateLimit: { windowSize: 10, maxRequests: 100 },
  })
    .input(inputSchema)
    .output(decisionProfileWithPhasesEncoder)
    .query(async ({ input, ctx }) => {
      const { user } = ctx;
      const { slug } = input;

      const result = await getDecisionBySlug({
        slug,
        user,
      });

      const { profileId, id } = result.processInstance;
      if (!profileId) {
        throw new Error('Decision profile ID is missing');
      }

      const roles = await getProfileAccessRoles({
        user,
        profileId,
      });

      const decisionsBitField = collapseRoles(roles)['decisions'] ?? 0;

      ctx.registerQueryChannels([Channels.decisionInstance(id)]);

      const decision = decisionProfileWithPhasesEncoder.parse({
        ...result,
        processInstance: {
          ...result.processInstance,
          access: fromDecisionBitField(decisionsBitField),
        },
      });

      return decision.processInstance.access?.admin
        ? decision
        : {
            ...decision,
            processInstance: withoutAdminOnlyFields(decision.processInstance),
          };
    }),
});

type DecisionInstance = z.infer<
  typeof decisionProfileWithPhasesEncoder
>['processInstance'];

function withoutAdminOnlyFields(instance: DecisionInstance): DecisionInstance {
  const { owner, steward, process, instanceData } = instance;
  const hideBudget = instanceData.config?.hideBudget === true;

  return {
    ...instance,
    owner: owner && { ...owner, email: null },
    steward: steward && { ...steward, email: null },
    ...(hideBudget && {
      phases: instance.phases.map(withoutBudget),
      instanceData: {
        ...instanceData,
        phases: instanceData.phases?.map(withoutBudget),
      },
      process: process && {
        ...process,
        processSchema: {
          ...process.processSchema,
          phases: process.processSchema.phases.map(withoutBudget),
        },
      },
    }),
  };
}

function withoutBudget<T extends { settings?: Record<string, unknown> }>(
  phase: T,
): T {
  if (!phase.settings) {
    return phase;
  }
  const { budget: _budget, ...settings } = phase.settings;
  return { ...phase, settings };
}
