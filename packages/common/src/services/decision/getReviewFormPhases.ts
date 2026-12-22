import { getPhases } from './instancePhases';
import type { FormJsonSchema } from './types';
import { getPhaseFormSchema } from './utils/getPhaseFormSchema';

export interface ReviewFormPhase {
  phaseId: string;
  name: string;
  reviewFormSchema: FormJsonSchema;
}

export const getReviewFormPhases = async ({
  instance,
}: {
  instance: { id: string; instanceData: unknown };
}): Promise<ReviewFormPhase[]> => {
  const phases = await getPhases({ instance });

  return phases.flatMap((phase) => {
    const reviewFormSchema = getPhaseFormSchema({
      phases,
      phaseId: phase.phaseId,
      type: 'review',
    });
    return reviewFormSchema
      ? [
          {
            phaseId: phase.phaseId,
            name: phase.name || phase.phaseId,
            reviewFormSchema,
          },
        ]
      : [];
  });
};
