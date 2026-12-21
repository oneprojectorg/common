import { db } from '@op/db';
/* eslint-disable antfu/no-top-level-await */
/**
 * Seeds one decision with many proposals and a 22-field form, for load
 * measurements of the collaboration document store. Refuses to run twice:
 * run `--cleanup` first to delete a previous seed.
 *
 *   DATABASE_URL=… NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SERVICE_ROLE=… \
 *     pnpm w:db seed:scale [--count 10000] [--tiptap-count 50]
 *   … pnpm w:db seed:scale --cleanup
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';

import { createPlaces, createRandom } from './seedScale/content';
import { deleteScaleSeed } from './seedScale/deleteScaleSeed';
import { scaleProcessSchema } from './seedScale/formSchema';
import { insertProposalBatch, planProposals } from './seedScale/proposals';
import {
  ADMIN_EMAIL,
  INSTANCE_SLUG,
  createDecision,
  createPeople,
  ensureCategoryTerms,
  insertPlaces,
  isSeeded,
  setNextShortCode,
} from './seedScale/setup';

const allowedDatabaseUrls = [
  'postgresql://postgres:postgres@127.0.0.1:54322/postgres', // Development database
  'postgresql://postgres:postgres@127.0.0.1:55322/postgres', // Test database
  'postgresql://postgres:postgres@127.0.0.1:56322/postgres', // E2E database
];

if (!process.env.DB_SEEDING) {
  throw new Error('You must set DB_SEEDING to "true" when seeding');
}

if (!allowedDatabaseUrls.includes(process.env.DATABASE_URL || '')) {
  throw new Error('You are seeding a database that is not local');
}

const BATCH_SIZE = 500;

const { values: options } = parseArgs({
  options: {
    count: { type: 'string', default: '10000' },
    'tiptap-count': { type: 'string', default: '50' },
    seed: { type: 'string', default: '20261221' },
    cleanup: { type: 'boolean', default: false },
  },
});

const supabaseUrl =
  process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRole = process.env.SUPABASE_SERVICE_ROLE;
if (!supabaseUrl || !serviceRole) {
  throw new Error(
    'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE for the database’s Supabase stack',
  );
}

const supabase = createClient(supabaseUrl, serviceRole, {
  auth: { persistSession: false, autoRefreshToken: false },
});

if (options.cleanup) {
  await deleteScaleSeed({ supabase });
  console.log('Deleted the scale seed');
  await db.$client.end();
  process.exit(0);
}

const count = parsePositiveInteger(options.count, '--count');
const tipTapCount = parseNonNegativeInteger(
  options['tiptap-count'],
  '--tiptap-count',
);

if (await isSeeded()) {
  throw new Error(
    'The scale seed already exists. Run `pnpm w:db seed:scale --cleanup` first.',
  );
}

const startedAt = performance.now();
const random = createRandom(Number(options.seed));

const people = await createPeople({ supabase });
console.log(`Created ${people.all.length} users and their organization`);

const decision = await createDecision({ people, schema: scaleProcessSchema });
const places = createPlaces(random);
const locationIds = await insertPlaces(places);
const categoryTermIds = await ensureCategoryTerms();
console.log(`Created decision ${decision.slug} (${secondsSince(startedAt)} s)`);
const proposalsStartedAt = performance.now();

const plan = planProposals({
  random,
  count,
  tipTapCount,
  people,
  instanceId: decision.instanceId,
});

const stateSizes: number[] = [];
let inserted = 0;
for (let start = 0; start < plan.length; start += BATCH_SIZE) {
  const batch = plan.slice(start, start + BATCH_SIZE);
  const sizes = await insertProposalBatch({
    batch,
    random,
    places,
    locationIds,
    categoryTermIds,
    instanceId: decision.instanceId,
  });
  stateSizes.push(...sizes);
  inserted += batch.length;
  console.log(
    `Inserted ${inserted}/${plan.length} proposals (${secondsSince(startedAt)} s)`,
  );
}

const submittedCount = plan.filter((proposal) => proposal.isSubmitted).length;
const ourDraftCount = plan.filter(
  (proposal) => proposal.backend === 'hocuspocus' && !proposal.isSubmitted,
).length;
await setNextShortCode({
  instanceId: decision.instanceId,
  submittedCount,
});

const editable = plan.find(
  (proposal) =>
    proposal.backend === 'hocuspocus' &&
    proposal.isSubmitted &&
    proposal.author.email === ADMIN_EMAIL,
);
const viewable = plan.find(
  (proposal) =>
    proposal.backend === 'hocuspocus' &&
    proposal.isSubmitted &&
    proposal.author.email !== ADMIN_EMAIL,
);

console.log(`
Done in ${secondsSince(startedAt)} s (proposals: ${secondsSince(proposalsStartedAt)} s)
  proposals: ${count} with a document row (${count - ourDraftCount} submitted), ${tipTapCount} without one
  process slug: ${decision.slug}
  admin email: ${ADMIN_EMAIL} (sign in with an email code)
  editor (admin is the author): /en/decisions/${INSTANCE_SLUG}/proposal/${editable?.profileId ?? '-'}/edit
  viewer: /en/decisions/${INSTANCE_SLUG}/proposal/${viewable?.profileId ?? '-'}
  state bytes: ${describeSizes(stateSizes)}`);

await db.$client.end();

function describeSizes(sizes: number[]): string {
  const sorted = [...sizes].sort((a, b) => a - b);
  const at = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
  return `median ${at(0.5)}, p95 ${at(0.95)}, max ${sorted.at(-1)} (n = ${sorted.length})`;
}

function secondsSince(start: number): string {
  return ((performance.now() - start) / 1000).toFixed(1);
}

function parsePositiveInteger(raw: string, name: string): number {
  const value = parseNonNegativeInteger(raw, name);
  if (value === 0) {
    throw new Error(`${name} must be at least 1`);
  }
  return value;
}

function parseNonNegativeInteger(raw: string, name: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number, got "${raw}"`);
  }
  return value;
}
