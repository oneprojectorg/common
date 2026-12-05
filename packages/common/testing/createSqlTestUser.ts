import { db } from '@op/db/test';
import type { User } from '@supabase/supabase-js';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import { allowListNetworkTestEmail } from './networkMember';

/**
 * Creates a confirmed email user with SQL, in the shape that a GoTrue sign-up
 * leaves, with no GoTrue call and no bcrypt hash. The
 * `on_auth_signup_create_user` trigger creates the `public.users` row and the
 * individual profile. The user has no password and cannot sign in: a test that
 * needs a session must use `createTestUser`.
 */
export async function createSqlTestUser(
  email: string,
): Promise<{ user: User; session: null }> {
  const id = randomUUID();
  const normalizedEmail = email.toLowerCase();
  const now = new Date().toISOString();

  // GoTrue reads the token columns into Go strings, so they must be '' and
  // not NULL.
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, confirmation_token, recovery_token,
        email_change_token_new, email_change, raw_app_meta_data,
        raw_user_meta_data, created_at, updated_at, is_sso_user, is_anonymous
      )
      VALUES (
        '00000000-0000-0000-0000-000000000000', ${id}, 'authenticated',
        'authenticated', ${normalizedEmail}, '', ${now}, '', '', '', '',
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
        jsonb_build_object(
          'sub', ${id}::text, 'email', ${normalizedEmail}::text,
          'email_verified', true, 'phone_verified', false
        ),
        ${now}, ${now}, false, false
      )
    `);
    await tx.execute(sql`
      INSERT INTO auth.identities (
        provider_id, user_id, identity_data, provider, created_at, updated_at
      )
      VALUES (
        ${id}, ${id},
        jsonb_build_object(
          'sub', ${id}::text, 'email', ${normalizedEmail}::text,
          'email_verified', false, 'phone_verified', false
        ),
        'email', ${now}, ${now}
      )
    `);
  });

  await allowListNetworkTestEmail(normalizedEmail);

  return {
    user: {
      id,
      aud: 'authenticated',
      role: 'authenticated',
      email: normalizedEmail,
      email_confirmed_at: now,
      confirmed_at: now,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {
        sub: id,
        email: normalizedEmail,
        email_verified: true,
        phone_verified: false,
      },
      created_at: now,
      updated_at: now,
      is_anonymous: false,
    },
    session: null,
  };
}
