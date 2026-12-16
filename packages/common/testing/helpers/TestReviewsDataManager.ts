import { db } from '@op/db/client';
import {
  ProcessPhaseFormSchemaType,
  ProposalRelationshipType,
  ProposalReviewAssignmentStatus,
  ProposalReviewState,
  attachments,
  formSchemas,
  objectsInStorage,
  processInstances,
  processPhaseFormSchemas,
  proposalAttachments,
  proposalRelationships,
} from '@op/db/schema';
import { eq } from 'drizzle-orm';

import { type RubricTemplateSchema, createDecisionRole } from '../../src';
import {
  assertInstancePhase,
  invalidateDecisionInstance,
} from '../../src/services/decision';
import { phaseIdOf } from '../../src/services/decision/phaseHelpers';
import {
  createInstanceMember as coreCreateInstanceMember,
  grantInstanceReviewerRole,
  testSimpleVotingSchema,
} from '../data/decision-data';
import {
  configureProcessReviews,
  createProposalReview,
  createReviewScenario,
  defaultReviewSettings,
} from '../data/review-data';
import { supabaseTestAdminClient } from '../supabase';
import { TestDecisionsDataManager } from './TestDecisionsDataManager';
import { loadPhaseRows, syncPhaseRows } from './phaseRowFixtures';

type DecisionProcessSchema = NonNullable<
  Parameters<TestDecisionsDataManager['createDecisionSetup']>[0]
>['processSchema'];

interface ReviewParticipant {
  authUserId: string;
  email: string;
  profileId: string;
}

interface ReviewAssignmentContext {
  organization: { id: string; profileId: string };
  process: { id: string };
  instance: {
    instance: {
      id: string;
    };
    profileId: string;
  };
  defaultReviewer: ReviewParticipant;
}

interface CreateReviewAssignmentOptions {
  context?: ReviewAssignmentContext;
  reviewer?: ReviewParticipant;
  author?: ReviewParticipant;
  title?: string;
  description?: string;
  status?: ProposalReviewAssignmentStatus;
  /** Phase the assignment is pinned to (defaults to `'review'`). */
  phaseId?: string;
  /** Assignment timestamp (defaults to `now()`) — pin it to control ordering. */
  assignedAt?: string;
}

/** Creates review-focused test fixtures on top of the decision test setup. */
export class TestReviewsDataManager {
  private testId: string;
  private decisions: TestDecisionsDataManager;

  constructor(
    testId: string,
    onTestFinished: (fn: () => void | Promise<void>) => void,
  ) {
    this.testId = testId;
    this.decisions = new TestDecisionsDataManager(testId, onTestFinished);
  }

  /** Creates a configured review context for review API tests. */
  async createContext(
    opts: { processSchema?: DecisionProcessSchema } = {},
  ): Promise<ReviewAssignmentContext> {
    const setup = await this.decisions.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
      processSchema: opts.processSchema ?? testSimpleVotingSchema,
    });

    const instance = setup.instance;

    const reviewerUser = await db.query.users.findFirst({
      where: {
        authUserId: setup.user.id,
      },
      columns: {
        profileId: true,
      },
    });

    if (!reviewerUser?.profileId) {
      throw new Error(`No user profile found for auth user ${setup.user.id}`);
    }

    await Promise.all([
      grantInstanceReviewerRole({
        instanceProfileId: instance.profileId,
        authUserId: setup.user.id,
        email: setup.userEmail,
        roleName: 'Creator Reviewer',
      }),
      configureProcessReviews({
        processId: setup.process.id,
        settings: defaultReviewSettings,
      }),
    ]);

    return {
      organization: setup.organization,
      process: setup.process,
      instance,
      defaultReviewer: {
        authUserId: setup.user.id,
        email: setup.userEmail,
        profileId: reviewerUser.profileId,
      },
    };
  }

  /** Creates a reviewer with access to the review context instance. */
  async createReviewer(context: ReviewAssignmentContext) {
    const reviewer = await this.decisions.createMemberUser({
      organization: context.organization,
    });

    await this.decisions.grantProfileAccess(
      context.instance.profileId,
      reviewer.authUserId,
      reviewer.email,
      true,
    );

    return {
      authUserId: reviewer.authUserId,
      email: reviewer.email,
      profileId: reviewer.profileId,
    };
  }

  /**
   * Creates a member user granted a custom "Reviewer" role on the instance —
   * READ + REVIEW on the decisions zone, no ADMIN. Mirrors a production
   * reviewer who has the REVIEW capability but isn't a profile admin.
   */
  async createInstanceReviewerWithRole(context: ReviewAssignmentContext) {
    const reviewerRole = await createDecisionRole({
      name: `Reviewer-${this.testId}`,
      profileId: context.instance.profileId,
      permissions: {
        decisions: {
          type: 'decision',
          value: {
            create: false,
            read: true,
            update: false,
            delete: false,
            admin: false,
            inviteMembers: false,
            review: true,
            submitProposals: false,
            vote: false,
            developProposals: false,
          },
        },
      },
    });

    const reviewer = await this.decisions.createMemberUser({
      organization: context.organization,
      instanceProfileIds: [context.instance.profileId],
      roleIds: { [context.instance.profileId]: reviewerRole.id },
    });

    return {
      authUserId: reviewer.authUserId,
      email: reviewer.email,
      profileId: reviewer.profileId,
    };
  }

  /**
   * Creates a participant with Member-only access on the instance profile —
   * i.e. READ on decisions, but no REVIEW and no ADMIN. Useful to assert
   * that non-reviewer, non-admin callers cannot see reviewer-scoped data.
   */
  async createInstanceMember(context: ReviewAssignmentContext) {
    if (!supabaseTestAdminClient) {
      throw new Error('Supabase admin test client not initialized');
    }

    const { user } = await coreCreateInstanceMember({
      supabaseAdmin: supabaseTestAdminClient,
      testId: this.testId,
      organization: { id: context.organization.id },
      instanceProfileId: context.instance.profileId,
    });

    this.decisions.trackAuthUserForCleanup(user.authUserId);
    this.decisions.trackProfileForCleanup(user.profileId);

    return {
      authUserId: user.authUserId,
      email: user.email,
      profileId: user.profileId,
    };
  }

  /**
   * Advances a process instance to the given phase by stamping `currentStateId`.
   * The reviews context configures the instance with `testSimpleVotingSchema`,
   * which already includes `'review'` in `instanceData.phases`, so no further
   * fixture mutation is needed here.
   */
  async setCurrentPhase(instanceId: string, phaseId: string) {
    await db
      .update(processInstances)
      .set({ currentStateId: phaseId })
      .where(eq(processInstances.id, instanceId));
    // Mirror advancePhase, which busts the getInstance cache; a direct write
    // otherwise leaves an earlier getInstance serving a stale currentStateId.
    await invalidateDecisionInstance(instanceId);
  }

  /** Sets `endDate` on a phase entry in `instanceData.phases`. */
  async setPhaseEndDate(instanceId: string, phaseId: string, endDate: string) {
    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instanceId },
    });
    const instanceData =
      (instanceRecord?.instanceData as {
        phases?: Array<Record<string, unknown>>;
      } | null) ?? {};
    const phases = (instanceData.phases ?? []).map((p) =>
      p?.phaseId === phaseId ? { ...p, endDate } : p,
    );
    await db
      .update(processInstances)
      .set({
        instanceData: {
          ...instanceData,
          phases,
        },
      })
      .where(eq(processInstances.id, instanceId));
    await syncPhaseRows(instanceId, phases);
  }

  /**
   * Opts a phase into (or out of) open reviews by merging
   * `rules.reviews.openReviews` into that phase entry in `instanceData.phases`.
   */
  async setPhaseOpenReviews(
    instanceId: string,
    phaseId: string,
    openReviews: boolean,
  ) {
    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instanceId },
    });
    const instanceData =
      (instanceRecord?.instanceData as {
        phases?: Array<{ phaseId: string; rules?: Record<string, unknown> }>;
      } | null) ?? {};
    // Mirror the service posture: an unknown phase is a hard error, not a
    // silent no-op. Throws NotFoundError, exactly like production reads.
    assertInstancePhase({ instance: { instanceData }, phaseId });
    const phases = (instanceData.phases ?? []).map((p) => {
      if (p.phaseId !== phaseId) {
        return p;
      }
      const rules = p.rules ?? {};
      const reviews =
        (rules.reviews as Record<string, unknown> | undefined) ?? {};
      return {
        ...p,
        rules: { ...rules, reviews: { ...reviews, openReviews } },
      };
    });
    await db
      .update(processInstances)
      .set({
        instanceData: {
          ...instanceData,
          phases,
        },
      })
      .where(eq(processInstances.id, instanceId));
    await syncPhaseRows(instanceId, phases);
  }

  /** Sets the rubric template on a process instance for review API tests. */
  async setRubricTemplate(
    context: ReviewAssignmentContext,
    rubricTemplate: RubricTemplateSchema,
  ) {
    const instanceRecord = await db.query.processInstances.findFirst({
      where: {
        id: context.instance.instance.id,
      },
    });

    if (!instanceRecord) {
      throw new Error(
        `Process instance not found: ${context.instance.instance.id}`,
      );
    }

    const instanceData =
      instanceRecord.instanceData &&
      typeof instanceRecord.instanceData === 'object'
        ? instanceRecord.instanceData
        : {};

    await db
      .update(processInstances)
      .set({
        instanceData: {
          ...instanceData,
          rubricTemplate,
        },
      })
      .where(eq(processInstances.id, context.instance.instance.id));
  }

  /** Sets a phase-level rubric template (overrides the instance-level one for that phase). */
  async setPhaseRubricTemplate(
    instanceId: string,
    phaseId: string,
    rubricTemplate: RubricTemplateSchema,
  ) {
    const instanceRecord = await db.query.processInstances.findFirst({
      where: { id: instanceId },
    });
    const instanceData =
      (instanceRecord?.instanceData as {
        phases?: Array<{ phaseId: string }>;
      } | null) ?? {};
    // Mirror the service posture: an unknown phase is a hard error, not a
    // silent no-op. Throws NotFoundError, exactly like production reads.
    assertInstancePhase({ instance: { instanceData }, phaseId });
    const phases = (instanceData.phases ?? []).map((p) =>
      p.phaseId === phaseId ? { ...p, rubricTemplate } : p,
    );
    await db
      .update(processInstances)
      .set({
        instanceData: {
          ...instanceData,
          phases,
        },
      })
      .where(eq(processInstances.id, instanceId));
    await syncPhaseRows(instanceId, phases);
  }

  /** Saves a phase rubric as a form row and a `review` link, as `updatePhase` stores it. */
  async setPhaseRubricForm(
    instanceId: string,
    phaseId: string,
    rubricTemplate: RubricTemplateSchema,
  ) {
    const row = (await loadPhaseRows(instanceId)).find(
      (phase) => phaseIdOf(phase) === phaseId,
    );
    if (!row) {
      throw new Error(`Phase ${phaseId} has no row on instance ${instanceId}`);
    }
    const [form] = await db
      .insert(formSchemas)
      .values({
        processInstanceId: instanceId,
        name: 'Rubric',
        schema: rubricTemplate,
      })
      .returning({ id: formSchemas.id });
    if (!form) {
      throw new Error('Form schema insert returned no row');
    }
    await db.insert(processPhaseFormSchemas).values({
      processPhaseId: row.id,
      formSchemaId: form.id,
      type: ProcessPhaseFormSchemaType.REVIEW,
    });
    await invalidateDecisionInstance(instanceId);
  }

  /** Creates a single review assignment and the minimum related data it needs. */
  async createReviewAssignment(opts: CreateReviewAssignmentOptions = {}) {
    const context = opts.context ?? (await this.createContext());
    const reviewer = opts.reviewer ?? context.defaultReviewer;

    const resolvedAuthor =
      opts.author ??
      (await this.decisions.createMemberUser({
        organization: context.organization,
        instanceProfileIds: [context.instance.profileId],
      }));

    const { proposal, assignment } = await createReviewScenario({
      instance: { id: context.instance.instance.id },
      author: resolvedAuthor,
      reviewer: { profileId: reviewer.profileId },
      proposalData: {
        title: opts.title ?? 'Community Garden Expansion',
        ...(opts.description ? { description: opts.description } : {}),
      },
      assignmentStatus: opts.status,
      phaseId: opts.phaseId,
      assignedAt: opts.assignedAt,
    });

    this.decisions.trackProfileForCleanup(proposal.profileId);

    // Review writes and the revision cycle only run while the assignment's
    // phase is current, so start there; tests exercising a stale assignment
    // advance the instance afterwards with setCurrentPhase.
    await this.setCurrentPhase(
      context.instance.instance.id,
      opts.phaseId ?? 'review',
    );

    return {
      context,
      assignment: {
        id: assignment.id,
        status: assignment.status,
      },
      author: resolvedAuthor,
      proposal,
      reviewer,
      instance: context.instance,
    };
  }

  /**
   * Gives `reviewer` two assignments on a proposal merged into
   * `targetProposalId`: one pending, one completed with a submitted review.
   * Neither is an eligible assignment, so no read should count them.
   */
  async createMergedAwayAssignments({
    context,
    reviewer = context.defaultReviewer,
    targetProposalId,
  }: {
    context: ReviewAssignmentContext;
    reviewer?: ReviewParticipant;
    targetProposalId: string;
  }) {
    const [pending, completed] = await Promise.all([
      this.createReviewAssignment({
        context,
        reviewer,
        title: 'Merged away pending',
        status: ProposalReviewAssignmentStatus.PENDING,
      }),
      this.createReviewAssignment({
        context,
        reviewer,
        title: 'Merged away completed',
        status: ProposalReviewAssignmentStatus.COMPLETED,
      }),
    ]);

    await createProposalReview({
      assignmentId: completed.assignment.id,
      state: ProposalReviewState.SUBMITTED,
      reviewData: { answers: {}, rationales: {} },
      submittedAt: new Date().toISOString(),
    });

    // The edge directly: the reads are under test, not mergeProposals. It
    // cascades away with the proposals at cleanup.
    await db.insert(proposalRelationships).values(
      [pending, completed].map(({ proposal }) => ({
        processInstanceId: context.instance.instance.id,
        sourceProposalId: proposal.id,
        targetProposalId,
        relationshipType: ProposalRelationshipType.MERGED,
      })),
    );

    return { pending, completed };
  }

  /**
   * Links `sourceProposalId` to `targetProposalId` with a `developed` edge.
   * Pin `createdAt` to control edge order; set `deletedAt` for an unlinked edge.
   */
  async createDevelopedEdge({
    context,
    sourceProposalId,
    targetProposalId,
    createdAt,
    deletedAt,
  }: {
    context: ReviewAssignmentContext;
    sourceProposalId: string;
    targetProposalId: string;
    createdAt?: string;
    deletedAt?: string;
  }) {
    // The edge directly: the reads are under test, not createDevelopedProposal.
    // It cascades away with the proposals at cleanup.
    await db.insert(proposalRelationships).values({
      processInstanceId: context.instance.instance.id,
      sourceProposalId,
      targetProposalId,
      relationshipType: ProposalRelationshipType.DEVELOPED,
      createdAt,
      deletedAt,
    });
  }

  /** Attaches a file to an existing proposal for review payload tests. */
  async attachFileToProposal({
    proposalId,
    uploadedByProfileId,
    fileName,
  }: {
    proposalId: string;
    uploadedByProfileId: string;
    fileName: string;
  }) {
    const [storageObject] = await db
      .insert(objectsInStorage)
      .values({
        bucketId: 'assets',
        name: `review-test/${proposalId}/${fileName}`,
      })
      .returning();

    if (!storageObject) {
      throw new Error(
        'Failed to create storage object for proposal attachment',
      );
    }

    const [attachment] = await db
      .insert(attachments)
      .values({
        storageObjectId: storageObject.id,
        fileName,
        mimeType: 'application/pdf',
        fileSize: 1024,
        profileId: uploadedByProfileId,
      })
      .returning();

    if (!attachment) {
      throw new Error('Failed to create attachment for proposal');
    }

    await db.insert(proposalAttachments).values({
      proposalId,
      attachmentId: attachment.id,
      uploadedBy: uploadedByProfileId,
    });

    return attachment;
  }
}
