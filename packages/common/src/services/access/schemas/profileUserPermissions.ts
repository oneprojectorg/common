import { z } from 'zod';

// A Postgres `integer` holds the bitfield, so bit 31 cannot be stored.
const MAX_PERMISSION_BITFIELD = 2 ** 31 - 1;

/** Zone name → permission bitfield, for permissions granted to a member directly. */
export const profileUserPermissionsSchema = z.record(
  z.string().min(1),
  z.number().int().min(0).max(MAX_PERMISSION_BITFIELD),
);

export type ProfileUserPermissions = z.infer<
  typeof profileUserPermissionsSchema
>;
