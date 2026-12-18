import { db } from '@op/db/client';
import {
  locations,
  profileUserToAccessRoles,
  profileUsers,
  profiles,
  profilesLocations,
} from '@op/db/schema';
import { ROLES } from '@op/db/seedData/accessControl';
import type { User } from '@op/supabase/lib';
import { inArray, or } from 'drizzle-orm';

import { type Project, createProject } from '../../src';
import type { CreateProjectInput } from '../../src/services/projects/schemas';
import { projectFallbackPlaceId } from '../../src/services/projects/utils';
import { TestProfileUserDataManager } from './TestProfileUserDataManager';

/**
 * Creates network users and projects through `createProject`, and deletes
 * them when the test finishes. Deleting a project's profile cascades to the
 * project, its memberships and its location link.
 *
 * @example
 * ```ts
 * it('does something', async ({ task, onTestFinished }) => {
 *   const testData = new TestProjectsDataManager(task.id, onTestFinished);
 *   const creator = await testData.createUser();
 *   const project = await testData.createProject({ user: creator });
 * });
 * ```
 */
export class TestProjectsDataManager {
  private testId: string;
  private users: TestProfileUserDataManager;
  private projectProfileIds: string[] = [];
  private placeIds: string[] = [];

  constructor(
    testId: string,
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) {
    this.testId = testId;
    this.users = new TestProfileUserDataManager(testId, onTestFinished);
    onTestFinished(() => this.cleanup());
  }

  /** A network user that is a member of no project. */
  async createUser(): Promise<User> {
    const { authUserId, email } = await this.users.createStandaloneUser();

    return {
      id: authUserId,
      email,
      user_metadata: {},
      app_metadata: {},
      aud: 'authenticated',
    };
  }

  async createProject({
    user,
    data,
  }: {
    user: User;
    data?: Partial<CreateProjectInput>;
  }): Promise<Project> {
    const project = await createProject({
      user,
      data: { name: `Project ${this.testId}`, ...data },
    });
    this.trackProject(project);

    return project;
  }

  /**
   * Adds a new network user to the project with the global Member role,
   * which reads the profile and nothing else.
   */
  async addReadOnlyMember({ project }: { project: Project }): Promise<User> {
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
      accessRoleId: ROLES.MEMBER.id,
    });

    return member;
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
      }
    }
  }
}
