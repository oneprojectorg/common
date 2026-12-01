import type { NormalizedRole } from 'access-zones';
import { checkPermission, permission } from 'access-zones';

// Content edits require standing on the proposal's OWN profile. The gate bit
// is READ because it is the one bit a co-author's grant carries in every
// environment; a plain process member holds no role on the proposal profile.
export const canEditProposalContent = (
  proposalRoles: NormalizedRole[],
): boolean => checkPermission({ profile: permission.READ }, proposalRoles);
