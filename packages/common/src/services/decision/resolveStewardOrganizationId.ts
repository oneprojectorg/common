import { logger } from '@op/logging';

import { NotFoundError } from '../../utils';
import { assertOrganizationByProfileId } from '../assert';

/** The organization whose profile stewards a process. Undefined when the steward is not an organization or the lookup fails. */
export const resolveStewardOrganizationId = async (
  stewardProfileId?: string | null,
): Promise<string | undefined> => {
  if (!stewardProfileId) {
    return undefined;
  }

  try {
    const organization = await assertOrganizationByProfileId(stewardProfileId);
    return organization.id;
  } catch (error) {
    if (!(error instanceof NotFoundError)) {
      logger.error('Failed to resolve the steward organization', {
        error,
        stewardProfileId,
      });
    }
    return undefined;
  }
};
