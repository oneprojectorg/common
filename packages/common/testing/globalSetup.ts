import { GLOBAL_USER_IDS } from '@op/core';
import * as schema from '@op/db/schema';
import { ACCESS_ROLES, ACCESS_ZONES } from '@op/db/seedData/accessControl';
import { count, eq, getTableName, ilike, inArray } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { TestProject } from 'vitest/node';

import { NETWORK_TEST_EMAIL_DOMAIN } from './constants';
import type {} from './hocuspocus';
import { TEST_ENV } from './vitest';

let stopHocuspocus: (() => Promise<void>) | undefined;

/**
 * Global setup for Vitest - runs once before all test files
 * This ensures migrations and seeding happen only once per test run
 */
export async function setup(project: TestProject) {
  console.log('🔄 Running Drizzle migrations...');

  const { execSync } = await import('child_process');
  const path = await import('path');

  const projectRoot = path.resolve(process.cwd(), '../..');
  const migrationCommand = 'pnpm w:db migrate:test';

  try {
    execSync(migrationCommand, {
      cwd: projectRoot,
      stdio: 'inherit',
    });
    console.log('✅ Drizzle migrations completed successfully');
  } catch (error: any) {
    console.warn('⚠️  Migration warning:', error.message);
    console.warn(
      '   Tests will continue, but some may fail if schema is outdated',
    );
  }

  try {
    console.log('🌱 Running database seed...');
    const seedCommand = 'pnpm w:db seed:test';

    execSync(seedCommand, {
      cwd: projectRoot,
      stdio: 'inherit',
    });
    console.log('✅ Database seed completed successfully');
  } catch (seedError: any) {
    console.warn('⚠️  Seeding warning:', seedError.message.split('\n')[0]);
    console.warn('   Tests will continue without seed data');
  }

  const hocuspocus = await startTestHocuspocus();
  stopHocuspocus = hocuspocus.stop;
  project.provide('hocuspocusInternalUrl', hocuspocus.url);
}

/**
 * Global teardown for Vitest - runs once after all test files complete
 * Removes seeded data, then verifies all tables are empty.
 */
export async function teardown() {
  await stopHocuspocus?.();

  const databaseUrl = process.env.DATABASE_URL || process.env.TEST_DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL or TEST_DATABASE_URL environment variable is not set',
    );
  }

  const db = drizzle({
    connection: { url: databaseUrl },
    schema,
    casing: 'snake_case',
  });

  // Seeded tables that will be "deseeded" - only the exact seeded rows should exist
  // Storage tables (buckets, objects) are managed by Supabase and persist between tests
  const seededTables = new Set([
    'access_roles',
    'access_role_permissions_on_access_zones',
    'access_zones',
    'buckets', // Supabase storage - created by seed
    'objects', // Supabase storage - files uploaded during tests
    'taxonomies', // Shared across concurrent tests; cleaned up opportunistically
  ]);

  // Get all table objects from schema (filter for actual PgTable instances)
  const tables = Object.entries(schema).filter(
    (entry): entry is [string, PgTable] =>
      entry[1] instanceof PgTable && !seededTables.has(getTableName(entry[1])),
  );

  const accessZoneIds = ACCESS_ZONES.map((z) => z.id);
  const accessRoleIds = ACCESS_ROLES.map((r) => r.id);
  const DECISION_TEMPLATE_PROFILE_SLUG = 'decision-template-library';

  // Deseed: remove seeded data first (order matters due to FK constraints)
  console.log('🧹 Deseeding tables...');

  // Delete decision_processes (references profiles)
  await db
    .delete(schema.decisionProcesses)
    .where(
      eq(
        schema.decisionProcesses.createdByProfileId,
        db
          .select({ id: schema.profiles.id })
          .from(schema.profiles)
          .where(eq(schema.profiles.slug, DECISION_TEMPLATE_PROFILE_SLUG)),
      ),
    );

  // Delete the template profile
  await db
    .delete(schema.profiles)
    .where(eq(schema.profiles.slug, DECISION_TEMPLATE_PROFILE_SLUG));

  // Delete access control data
  await db
    .delete(schema.accessRolePermissionsOnAccessZones)
    .where(
      inArray(
        schema.accessRolePermissionsOnAccessZones.accessRoleId,
        accessRoleIds,
      ),
    );
  await db
    .delete(schema.accessRoles)
    .where(inArray(schema.accessRoles.id, accessRoleIds));
  await db
    .delete(schema.accessZones)
    .where(inArray(schema.accessZones.id, accessZoneIds));

  // Delete the global sentinel users seeded by seedGlobalUsers(). Remove the
  // public.users mirror first, then the auth.users source row.
  await db
    .delete(schema.users)
    .where(inArray(schema.users.authUserId, [...GLOBAL_USER_IDS]));
  await db
    .delete(schema.authUsers)
    .where(inArray(schema.authUsers.id, [...GLOBAL_USER_IDS]));

  // Delete the fixture allow-list entries from networkMember.ts.
  await db
    .delete(schema.allowList)
    .where(ilike(schema.allowList.email, `%@${NETWORK_TEST_EMAIL_DOMAIN}`));

  console.log('✅ Deseeding completed');

  // Check non-seeded tables are empty AFTER deseeding
  const errors: string[] = [];
  for (const [, table] of tables) {
    const tableName = getTableName(table);
    const [result] = await db.select({ count: count() }).from(table);
    const tableCount = result?.count ?? 0;

    if (tableCount !== 0) {
      errors.push(`Expected 0 rows in "${tableName}" but found ${tableCount}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Test cleanup failed. Tables not empty after deseeding:\n${errors.join('\n')}`,
    );
  }

  // Close the database connection to allow the process to exit
  await db.$client.end();
}

/**
 * Starts the real Hocuspocus service in this process, on a free port, against
 * the test database, so `flushDocuments` in the tests reaches a real server.
 */
async function startTestHocuspocus(): Promise<{
  url: string;
  stop: () => Promise<void>;
}> {
  // `@op/db` reads these when it is first imported.
  process.env.DATABASE_URL = TEST_ENV.DATABASE_URL;
  process.env.DB_POOL_MAX = TEST_ENV.DB_POOL_MAX;
  process.env.HOCUSPOCUS_JWT_SECRET = TEST_ENV.HOCUSPOCUS_JWT_SECRET;

  const { createCollaborationServer } = await import('@op/hocuspocus/server');
  const server = createCollaborationServer({ port: 0 });
  await server.listen();
  const url = `http://127.0.0.1:${server.address.port}`;
  console.log(`🧩 Hocuspocus listening on ${url}`);

  return {
    url,
    stop: async () => {
      await server.destroy();
      const { db } = await import('@op/db');
      await db.$client.end();
    },
  };
}
