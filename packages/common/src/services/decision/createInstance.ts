import { trackProcessCreated } from '@op/analytics';
import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { waitUntil } from '@vercel/functions';

import {
  blankInstanceData,
  composeInstanceTemplate,
} from './composeInstanceTemplate';
import {
  createDecisionInstance,
  resolveInstanceCreator,
} from './createInstanceFromTemplate';
import type { CreateInstanceInput } from './schemas/createInstance';
import {
  type DecisionInstanceData,
  createInstanceDataFromTemplate,
} from './schemas/instanceData';

export const createInstance = async ({
  draft,
  user,
}: {
  draft: CreateInstanceInput;
  user: User;
}) => {
  const creator = await resolveInstanceCreator(user);

  const instanceData =
    draft.phases.length > 0
      ? composeInstanceData(draft)
      : blankInstanceData(draft);

  const profile = await createDecisionInstance({
    ...creator,
    processId: null,
    instanceData,
    name: draft.name,
    phaseForms: { titleLabel: draft.proposalTitleLabel },
  });

  if (profile.processInstance) {
    const processId = profile.processInstance.id;
    const { stewardProfileId } = creator;
    waitUntil(
      (async () => {
        const organization = stewardProfileId
          ? await db.query.organizations.findFirst({
              where: { profileId: stewardProfileId },
              columns: { id: true },
            })
          : undefined;
        await trackProcessCreated(user.id, processId, {
          process_type: draft.type,
          owner_profile_id: creator.ownerProfileId,
          organization_id: organization?.id,
          phase_count: draft.phases.length,
          phase_kinds: draft.phases.map((phase) => phase.kind),
        });
      })(),
    );
  }

  return profile;
};

// The composed phases leave out the develop steps, so the phase at the first develop step's index is the one it goes in front of.
function composeInstanceData(draft: CreateInstanceInput): DecisionInstanceData {
  const template = composeInstanceTemplate(draft);
  const instanceData = createInstanceDataFromTemplate({ template });
  const developStepIndex = draft.phases.findIndex(
    (step) => step.kind === 'develop',
  );
  const anchorPhase =
    developStepIndex === -1 ? undefined : template.phases[developStepIndex];

  if (!anchorPhase) {
    return instanceData;
  }

  return {
    ...instanceData,
    developPlaceholder: { beforePhaseId: anchorPhase.id },
  };
}
