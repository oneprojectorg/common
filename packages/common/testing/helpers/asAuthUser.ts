import type { User } from '@op/supabase/lib';

/** A minimal signed-in Supabase user for calling a service directly. */
export const asAuthUser = (authUserId: string): User => ({
  id: authUserId,
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
});
