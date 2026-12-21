import { db } from '@op/db';
import {
  EntityType,
  ProcessStatus,
  allowList,
  authUsers,
  decisionProcesses,
  locations,
  organizationUserToAccessRoles,
  organizationUsers,
  organizations,
  processInstances,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  taxonomies,
  taxonomyTerms,
  users,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import type { SupabaseClient } from '@supabase/supabase-js';
import { eq, inArray, sql } from 'drizzle-orm';

import { type Place, slugify } from './content';
import { FOCUS_AREAS, type scaleProcessSchema } from './formSchema';

export interface Person {
  authUserId: string;
  email: string;
  profileId: string;
}

export interface People {
  admin: Person;
  authors: Person[];
  members: Person[];
  all: Person[];
}

/** Marks the taxonomy terms this seed made, so cleanup deletes only those. */
export const TERM_MARKER = { seededBy: 'seed-scale' };
/** Marks the `proposal` taxonomy when this seed made it. */
export const TAXONOMY_MARKER = 'seed-scale';
/** The first seeded process; its names predate `--slug` and stay as they were. */
export const DEFAULT_SLUG = 'scale-seed-decision';

const AUTHOR_COUNT = 8;
const MEMBER_COUNT = 2;

/** The per-process names of one seeded process; everything else is shared. */
export interface ScaleSeedNames {
  instanceSlug: string;
  instanceName: string;
  organizationSlug: string;
  organizationName: string;
  processName: string;
  adminEmail: string;
  emails: string[];
}

export function getScaleSeedNames(slug: string): ScaleSeedNames {
  const isDefault = slug === DEFAULT_SLUG;
  const emailPrefix = isDefault ? 'scale' : slug;
  const suffix = isDefault ? '' : ` (${slug})`;
  const adminEmail = `${emailPrefix}-admin@oneproject.org`;
  return {
    instanceSlug: slug,
    instanceName: `Scale Seed Participatory Budget${suffix}`,
    organizationSlug: isDefault
      ? 'scale-seed-organization'
      : `${slug}-organization`,
    organizationName: `Scale Seed Collective${suffix}`,
    processName: `Scale Seed Process${suffix}`,
    adminEmail,
    emails: [
      adminEmail,
      ...Array.from(
        { length: AUTHOR_COUNT },
        (_, index) => `${emailPrefix}-author-${index + 1}@oneproject.org`,
      ),
      ...Array.from(
        { length: MEMBER_COUNT },
        (_, index) => `${emailPrefix}-member-${index + 1}@oneproject.org`,
      ),
    ],
  };
}

/** Whether a previous run left its decision or one of its users. */
export async function isSeeded(names: ScaleSeedNames): Promise<boolean> {
  const [instanceProfile, authUser] = await Promise.all([
    db.query.profiles.findFirst({
      where: { slug: names.instanceSlug },
      columns: { id: true },
    }),
    db
      .select({ id: authUsers.id })
      .from(authUsers)
      .where(inArray(authUsers.email, names.emails))
      .limit(1),
  ]);
  return Boolean(instanceProfile) || authUser.length > 0;
}

/**
 * The organization and its users, made as the test data managers make them:
 * an auth user through the admin API (the signup trigger makes the user row
 * and the individual profile), onboarded and on the allow list.
 */
export async function createPeople({
  supabase,
  names,
}: {
  supabase: SupabaseClient;
  names: ScaleSeedNames;
}): Promise<People> {
  const [organizationProfile] = await db
    .insert(profiles)
    .values({ name: names.organizationName, slug: names.organizationSlug })
    .returning({ id: profiles.id });
  if (!organizationProfile) {
    throw new Error('Failed to create the organization profile');
  }
  const [organization] = await db
    .insert(organizations)
    .values({ profileId: organizationProfile.id })
    .returning({ id: organizations.id });
  if (!organization) {
    throw new Error('Failed to create the organization');
  }

  const all: Person[] = [];
  for (const email of names.emails) {
    all.push(
      await createPerson({
        supabase,
        email,
        organizationId: organization.id,
        accessRoleId:
          email === names.adminEmail ? ROLES.ADMIN.id : ROLES.MEMBER.id,
      }),
    );
  }

  const [admin, ...others] = all;
  if (!admin) {
    throw new Error('No admin user');
  }
  return {
    admin,
    authors: others.slice(0, AUTHOR_COUNT),
    members: others.slice(AUTHOR_COUNT),
    all,
  };
}

async function createPerson({
  supabase,
  email,
  organizationId,
  accessRoleId,
}: {
  supabase: SupabaseClient;
  email: string;
  organizationId: string;
  accessRoleId: string;
}): Promise<Person> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });
  if (error || !data.user) {
    throw new Error(`Failed to create ${email}: ${error?.message}`);
  }
  const authUserId = data.user.id;

  const now = new Date().toISOString();
  const [user] = await db
    .update(users)
    .set({ onboardedAt: now, tosAcceptedOn: now, privacyAcceptedOn: now })
    .where(eq(users.authUserId, authUserId))
    .returning({ profileId: users.profileId });
  if (!user?.profileId) {
    throw new Error(`The signup trigger made no profile for ${email}`);
  }

  await db
    .update(profiles)
    .set({ name: toDisplayName(email) })
    .where(eq(profiles.id, user.profileId));
  await db.insert(allowList).values({ email });

  const [organizationUser] = await db
    .insert(organizationUsers)
    .values({ organizationId, authUserId, email })
    .returning({ id: organizationUsers.id });
  if (!organizationUser) {
    throw new Error(`Failed to add ${email} to the organization`);
  }
  await db.insert(organizationUserToAccessRoles).values({
    organizationUserId: organizationUser.id,
    accessRoleId,
  });

  return { authUserId, email, profileId: user.profileId };
}

/**
 * The process and a published instance in its submission phase, as
 * `createDecisionInstance` in the test data managers writes them: the form is
 * the instance's `proposalTemplate` (no form rows, so `formSchemaId` stays
 * null), the admin holds the Admin role and the others the Member role.
 */
export async function createDecision({
  people,
  schema,
  names,
}: {
  people: People;
  schema: typeof scaleProcessSchema;
  names: ScaleSeedNames;
}): Promise<{ instanceId: string; profileId: string; slug: string }> {
  const [process] = await db
    .insert(decisionProcesses)
    .values({
      name: names.processName,
      description: schema.description,
      processSchema: schema,
      createdByProfileId: people.admin.profileId,
    })
    .returning({ id: decisionProcesses.id });
  if (!process) {
    throw new Error('Failed to create the decision process');
  }

  const [instanceProfile] = await db
    .insert(profiles)
    .values({
      name: names.instanceName,
      slug: names.instanceSlug,
      type: EntityType.DECISION,
    })
    .returning({ id: profiles.id });
  if (!instanceProfile) {
    throw new Error('Failed to create the decision profile');
  }

  const day = 24 * 60 * 60 * 1000;
  const submissionStart = Date.now() - 45 * day;
  const phaseLength = 90 * day;
  const instanceData = {
    templateId: schema.id,
    templateVersion: schema.version,
    templateName: schema.name,
    templateDescription: schema.description,
    proposalTemplate: schema.proposalTemplate,
    phases: schema.phases.map((phase, index) => ({
      phaseId: phase.id,
      name: phase.name,
      headline: phase.name,
      description: phase.description,
      rules: phase.rules,
      ...('selectionPipeline' in phase && {
        selectionPipeline: phase.selectionPipeline,
      }),
      settingsSchema: phase.settings,
      settings: {
        budget: 5_000_000,
        ...(phase.id === 'voting' && { maxVotesPerMember: 5 }),
      },
      startDate: new Date(submissionStart + index * phaseLength).toISOString(),
      endDate: new Date(
        submissionStart + (index + 1) * phaseLength,
      ).toISOString(),
    })),
  };

  const [instance] = await db
    .insert(processInstances)
    .values({
      name: names.instanceName,
      description: 'A decision with many proposals, for load measurements.',
      processId: process.id,
      profileId: instanceProfile.id,
      instanceData,
      currentStateId: schema.phases[0]?.id ?? 'submission',
      status: ProcessStatus.PUBLISHED,
      ownerProfileId: people.admin.profileId,
      stewardProfileId: people.admin.profileId,
    })
    .returning({ id: processInstances.id });
  if (!instance) {
    throw new Error('Failed to create the decision instance');
  }

  for (const person of people.all) {
    const [profileUser] = await db
      .insert(profileUsers)
      .values({
        profileId: instanceProfile.id,
        authUserId: person.authUserId,
        email: person.email,
        isOwner: person === people.admin,
      })
      .returning({ id: profileUsers.id });
    if (!profileUser) {
      throw new Error(`Failed to add ${person.email} to the decision`);
    }
    await db.insert(profileUserToAccessRoles).values({
      profileUserId: profileUser.id,
      accessRoleId: person === people.admin ? ROLES.ADMIN.id : ROLES.MEMBER.id,
    });
  }

  return {
    instanceId: instance.id,
    profileId: instanceProfile.id,
    slug: names.instanceSlug,
  };
}

/** The shared `locations` rows, keyed by place id; an earlier seed's rows are reused. */
export async function insertPlaces(
  places: Place[],
): Promise<Map<string, string>> {
  await db
    .insert(locations)
    .values(
      places.map((place) => ({
        placeId: place.placeId,
        address: place.address,
        location: sql`ST_SetSRID(ST_MakePoint(${place.lng}, ${place.lat}), 4326)`,
      })),
    )
    .onConflictDoNothing({ target: locations.placeId });
  const rows = await db
    .select({ id: locations.id, placeId: locations.placeId })
    .from(locations)
    .where(
      inArray(
        locations.placeId,
        places.map((place) => place.placeId),
      ),
    );
  return new Map(rows.map((row) => [row.placeId, row.id]));
}

/**
 * The `proposal` taxonomy term of each focus area, keyed by label. Terms are
 * global; a missing one is made as `ensureProposalTaxonomyTerms` makes it,
 * with a marker so cleanup deletes only terms this seed made.
 */
export async function ensureCategoryTerms(): Promise<Map<string, string>> {
  let taxonomy = await db.query.taxonomies.findFirst({
    where: { name: 'proposal' },
    columns: { id: true },
  });
  if (!taxonomy) {
    const [created] = await db
      .insert(taxonomies)
      .values({
        name: 'proposal',
        description:
          'Categories for organizing proposals in decision-making processes',
        namespaceUri: TAXONOMY_MARKER,
      })
      .returning({ id: taxonomies.id });
    taxonomy = created;
  }
  if (!taxonomy) {
    throw new Error('Failed to create the proposal taxonomy');
  }

  await db
    .insert(taxonomyTerms)
    .values(
      FOCUS_AREAS.map((label) => ({
        taxonomyId: taxonomy.id,
        termUri: slugify(label),
        label,
        definition: `Category for ${label} proposals`,
        data: TERM_MARKER,
      })),
    )
    .onConflictDoNothing();

  const terms = await db
    .select({ id: taxonomyTerms.id, label: taxonomyTerms.label })
    .from(taxonomyTerms)
    .where(
      sql`${taxonomyTerms.taxonomyId} = ${taxonomy.id} and ${inArray(taxonomyTerms.termUri, FOCUS_AREAS.map(slugify))}`,
    );
  return new Map(terms.map((term) => [term.label, term.id]));
}

/** Advances the counter past the codes the seed gave, as each submit does (ADR 0010). */
export async function setNextShortCode({
  instanceId,
  submittedCount,
}: {
  instanceId: string;
  submittedCount: number;
}): Promise<void> {
  await db
    .update(processInstances)
    .set({ nextShortCode: FIRST_SHORT_CODE + submittedCount })
    .where(eq(processInstances.id, instanceId));
}

/** The default of `decision_process_instances.next_short_code`. */
export const FIRST_SHORT_CODE = 101;

function toDisplayName(email: string): string {
  const [localPart = email] = email.split('@');
  return localPart
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
