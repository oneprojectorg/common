import type { DbClient } from '@op/db/client';
import type { NotificationCategory } from '@op/db/schema';
import type { z } from 'zod';

export interface VerbRecipient {
  authUserId: string;
  category: NotificationCategory;
  actionRequired: boolean;
}

export interface ActivityDraft {
  actorId: string | null;
  objectType: string;
  objectId: string;
  targetType: string | null;
  targetId: string | null;
  snapshot: Record<string, unknown>;
}

export interface NotificationVerb<TPayload, TContext> {
  verb: string;
  load: (payload: TPayload) => Promise<TContext | null>;
  contextSchema: z.ZodType<TContext>;
  buildActivity: (context: TContext, payload: TPayload) => ActivityDraft;
  skip?: (context: TContext, payload: TPayload) => string | null;
  isSuppressed?: (payload: TPayload) => Promise<boolean>;
  // Runs in the fan-out transaction and must lock the rows that the answering
  // write updates. That write then waits for the insert and resolves the row.
  getClosedReason?: (input: {
    payload: TPayload;
    db: DbClient;
  }) => Promise<string | null>;
  resolveRecipients: (
    context: TContext,
    payload: TPayload,
  ) => Promise<Array<VerbRecipient>>;
  messages: {
    gone: string;
    suppressed: string;
    noRecipients: string;
  };
}

export const defineVerb = <TPayload, TContext>(
  definition: NotificationVerb<TPayload, TContext>,
): NotificationVerb<TPayload, TContext> => definition;
