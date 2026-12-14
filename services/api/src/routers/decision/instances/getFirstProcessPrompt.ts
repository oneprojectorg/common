import { getFirstProcessPrompt } from '@op/common';
import { z } from 'zod';

import { networkAuthenticatedProcedure, router } from '../../../trpcFactory';

export const getFirstProcessPromptRouter = router({
  getFirstProcessPrompt: networkAuthenticatedProcedure()
    .input(z.void())
    .output(z.object({ isEligible: z.boolean() }))
    .query(({ ctx }) => getFirstProcessPrompt({ user: ctx.user })),
});
