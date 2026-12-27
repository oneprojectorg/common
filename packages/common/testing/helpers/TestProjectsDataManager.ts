import { invalidate } from '@op/cache';
import { db } from '@op/db/client';
import {
  locations,
  organizationUsers,
  profileStewards,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  profilesLocations,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import type { User } from '@op/supabase/lib';
import { and, eq, inArray, or } from 'drizzle-orm';

import { type Project, createProject } from '../../src';
import { getOrgAccessUser, orgUserCacheKey } from '../../src/services/access';
import type { CreateProjectInput } from '../../src/services/projects/schemas';
import { projectFallbackPlaceId } from '../../src/services/projects/utils';
import { TestOrganizationDataManager } from './TestOrganizationDataManager';
import { TestProfileUserDataManager } from './TestProfileUserDataManager';
import { deleteOutboxRowsForProfiles } from './outboxCleanup';

/** An organization that can steward projects, with one Admin and one Member. */
export type StewardOrganization = {
  organizationId: string;
  profileId: string;
  admin: User;
  member: User;
};

/**
 * Creates network users, steward organizations and projects through
 * `createProject`, and deletes them when the test finishes. Deleting a
 * project's profile cascades to the project, its memberships, its steward
 * links and its location link.
 *
 * @example
 * ```ts
 * it('does something', async ({ task, onTestFinished }) => {
 *   const testData = new TestProjectsDataManager(task.id, onTestFinished);
 *   const { project, steward } = await testData.createProject();
 *   // steward.admin may manage the project; steward.member may not.
 * });
 * ```
 */
export class TestProjectsDataManager {
  private testId: string;
  private users: TestProfileUserDataManager;
  private organizations: TestOrganizationDataManager;
  private projectProfileIds: string[] = [];
  private placeIds: string[] = [];

  constructor(
    testId: string,
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) {
    this.testId = testId;
    this.users = new TestProfileUserDataManager(testId, onTestFinished);
    this.organizations = new TestOrganizationDataManager(
      testId,
      onTestFinished,
    );
    onTestFinished(() => this.cleanup());
  }

  /**
   * A user that is a member of no project and no organization. Without
   * `emailDomain`, the user is inside the walled garden.
   */
  async createUser({
    emailDomain,
  }: { emailDomain?: string } = {}): Promise<User> {
    const { authUserId, email } =
      await this.users.createStandaloneUser(emailDomain);

    return toUser({ authUserId, email });
  }

  /**
   * An organization with one Admin and one Member, and no project. Pass an
   * `emailDomain` outside the network to put its users outside the walled
   * garden.
   */
  async createStewardOrganization({
    emailDomain,
  }: { emailDomain?: string } = {}): Promise<StewardOrganization> {
    const { organization, adminUser, memberUsers } =
      await this.organizations.createOrganization({
        users: { admin: 1, member: 1 },
        emailDomain,
      });
    const [memberUser] = memberUsers;

    if (!memberUser) {
      throw new Error(`Failed to create a member of ${organization.id}`);
    }

    return {
      organizationId: organization.id,
      profileId: organization.profileId,
      admin: toUser(adminUser),
      member: toUser(memberUser),
    };
  }

  /**
   * Creates a project as the Admin of `steward`. Without `steward`, a new
   * steward organization is made for the project.
   */
  async createProject({
    steward,
    data,
  }: {
    steward?: StewardOrganization;
    data?: Partial<Omit<CreateProjectInput, 'stewardProfileIds'>>;
  } = {}): Promise<{ project: Project; steward: StewardOrganization }> {
    const projectSteward = steward ?? (await this.createStewardOrganization());

    const project = await createProject({
      user: projectSteward.admin,
      data: {
        name: `Project ${this.testId}`,
        ...data,
        stewardProfileIds: [projectSteward.profileId],
      },
    });
    this.trackProject(project);

    return { project, steward: projectSteward };
  }

  /**
   * Makes `steward` another accepted steward of the project. Without
   * `steward`, a new steward organization is made.
   */
  async addSteward({
    project,
    steward,
  }: {
    project: Pick<Project, 'profileId'>;
    steward?: StewardOrganization;
  }): Promise<StewardOrganization> {
    const projectSteward = steward ?? (await this.createStewardOrganization());

    await db.insert(profileStewards).values({
      profileId: project.profileId,
      stewardProfileId: projectSteward.profileId,
      acceptedAt: new Date().toISOString(),
    });

    return projectSteward;
  }

  /**
   * Asks `steward` to steward the project: a pending link that grants
   * nothing. Without `steward`, a new steward organization is made.
   */
  async addPendingSteward({
    project,
    steward,
  }: {
    project: Project;
    steward?: StewardOrganization;
  }): Promise<StewardOrganization> {
    const projectSteward = steward ?? (await this.createStewardOrganization());

    await db.insert(profileStewards).values({
      profileId: project.profileId,
      stewardProfileId: projectSteward.profileId,
    });

    return projectSteward;
  }

  /** Adds an existing user to the organization with `role`. */
  async addOrganizationMember({
    user,
    organizationId,
    role,
  }: {
    user: User;
    organizationId: string;
    role: 'Admin' | 'Member';
  }): Promise<void> {
    if (!user.email) {
      throw new Error(`User ${user.id} has no email`);
    }

    await this.organizations.addUserToOrganization({
      authUserId: user.id,
      organizationId,
      email: user.email,
      role,
    });
  }

  /**
   * Adds a new network user to the project's own profile, with no steward
   * organization. The global Member role reads the profile and nothing else;
   * the global Admin role holds every bit.
   */
  async addDirectMember({
    project,
    role,
  }: {
    project: Project;
    role: 'Admin' | 'Member';
  }): Promise<User> {
    const member = await this.createUser();

    const [profileUser] = await db
      .insert(profileUsers)
      .values({
        profileId: project.profileId,
        authUserId: member.id,
        email: member.email,
      })
      .returning({ id: profileUsers.id });

    if (!profileUser) {
      throw new Error(`Failed to add a member to project ${project.id}`);
    }

    await db.insert(profileUserToAccessRoles).values({
      profileUserId: profileUser.id,
      accessRoleId: role === 'Admin' ? ROLES.ADMIN.id : ROLES.MEMBER.id,
    });

    return member;
  }

  /** Removes the user from the organization and drops their cached roles. */
  async removeFromOrganization({
    user,
    organizationId,
  }: {
    user: User;
    organizationId: string;
  }): Promise<void> {
    const removed = await db
      .delete(organizationUsers)
      .where(
        and(
          eq(organizationUsers.authUserId, user.id),
          eq(organizationUsers.organizationId, organizationId),
        ),
      )
      .returning({ id: organizationUsers.id });

    if (removed.length === 0) {
      throw new Error(`${user.id} is not a member of ${organizationId}`);
    }

    await invalidate({
      type: 'orgUser',
      params: orgUserCacheKey({ user, organizationId }),
    });
    getOrgAccessUser.invalidate({ user, organizationId });
  }

  /** Deletes a project that the test made another way (e.g. a tRPC call). */
  trackProject(project: Pick<Project, 'profileId'>): void {
    this.projectProfileIds.push(project.profileId);
  }

  /** Deletes a `locations` row that the test wrote with its own place id. */
  trackPlaceId(placeId: string): void {
    this.placeIds.push(placeId);
  }

  private async cleanup(): Promise<void> {
    const fallbackPlaceIds = this.projectProfileIds.map(projectFallbackPlaceId);
    const placeIds = [...this.placeIds, ...fallbackPlaceIds];

    if (placeIds.length === 0 && this.projectProfileIds.length === 0) {
      return;
    }

    try {
      await db
        .delete(locations)
        .where(
          or(
            inArray(locations.placeId, placeIds),
            inArray(
              locations.id,
              db
                .select({ id: profilesLocations.locationId })
                .from(profilesLocations)
                .where(
                  inArray(profilesLocations.profileId, this.projectProfileIds),
                ),
            ),
          ),
        );
    } finally {
      if (this.projectProfileIds.length > 0) {
        await db
          .delete(profiles)
          .where(inArray(profiles.id, this.projectProfileIds));
        await deleteOutboxRowsForProfiles(this.projectProfileIds);
      }
    }
  }
}

const toUser = ({
  authUserId,
  email,
}: {
  authUserId: string;
  email: string;
}): User => ({
  id: authUserId,
  email,
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
});
