import { Channels, UnauthorizedError, getInstance } from '@op/common';
import { ProcessStatus } from '@op/db/schema';

import {
  getInstanceInputSchema,
  processInstanceWithSchemaEncoder,
} from '../../../encoders/decision';
import {
  legacyGetInstanceInputSchema,
  legacyProcessInstanceEncoder,
} from '../../../encoders/legacyDecision';
import {
  networkAuthenticatedProcedure,
  openProcedure,
  router,
} from '../../../trpcFactory';

/**
 * Legacy getInstance endpoint - uses legacy encoders with state-based format.
 * Used by the legacy route: /profile/[slug]/decisions/[id]
 * @deprecated Use the new decision system instead
 */

export const getLegacyInstanceRouter = router({
  getLegacyInstance: networkAuthenticatedProcedure({
    rateLimit: { windowSize: 10, maxRequests: 100 },
  })
    .input(legacyGetInstanceInputSchema)
    .output(legacyProcessInstanceEncoder)
    .query(async ({ ctx, input }) => {
      const { user } = ctx;

      const instance = await getInstance({
        instanceId: input.instanceId,
        user,
      });

      return legacyProcessInstanceEncoder.parse({
        ...instance,
        instanceData: instance.instanceData,
        process: instance.process
          ? {
              ...instance.process,
              processSchema: (() => {
                const schema = (instance.process as any)?.processSchema;
                return typeof schema === 'object' &&
                  schema !== null &&
                  !Array.isArray(schema)
                  ? schema
                  : {};
              })(),
            }
          : null,
      });
    }),
});

/**
 * New getInstance endpoint - uses v2 encoders with phase-based format.
 * Used by the new route: /decisions/[slug]
 * Only supports new decision-making schemas.
 */
export const getInstanceRouter = router({
  getInstance: openProcedure({
    rateLimit: { windowSize: 10, maxRequests: 100 },
  })
    .input(getInstanceInputSchema)
    .output(processInstanceWithSchemaEncoder)
    .query(async ({ ctx, input }) => {
      const { user } = ctx;

      const instance = await getInstance({
        instanceId: input.instanceId,
        user,
      });

      // The service result is shared with other services, so the draft and
      // email rules for viewers who are not admins apply here.
      const isAdmin = instance.access.admin;
      if (instance.status === ProcessStatus.DRAFT && !isAdmin) {
        throw new UnauthorizedError("You don't have access to do this");
      }

      ctx.registerQueryChannels([Channels.decisionInstance(input.instanceId)]);

      const result = processInstanceWithSchemaEncoder.parse({
        ...instance,
        instanceData: instance.instanceData,
        process: instance.process,
      });

      return isAdmin
        ? result
        : {
            ...result,
            owner: result.owner && { ...result.owner, email: null },
            steward: result.steward && { ...result.steward, email: null },
          };
    }),
});
