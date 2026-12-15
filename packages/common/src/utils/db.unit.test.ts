import { GLOBAL_USER_PUBLIC } from '@op/core';
import { PgDialect, pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { excludeGlobalUsers } from './db';

const members = pgTable('members', { authUserId: uuid('auth_user_id') });

describe('excludeGlobalUsers', () => {
  it('excludes the public sentinel user by its auth user id', () => {
    const query = new PgDialect().sqlToQuery(
      excludeGlobalUsers(members.authUserId),
    );

    expect(query.sql).toBe('"members"."auth_user_id" not in ($1)');
    expect(query.params).toEqual([GLOBAL_USER_PUBLIC]);
  });
});
