import { cache } from '@op/cache';
import { and, asc, db, eq, inArray, or } from '@op/db/client';
import { formSchemas, proposals } from '@op/db/schema';
import { logger } from '@op/logging';
import { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { getPhases } from './instancePhases';
import { parseSchemaOptions } from './proposalDataSchema';
import { categoryTermUri } from './proposalTaxonomy';
import { isFormJsonSchema } from './readFormJsonSchema';
import type { DecisionInstanceData, ProcessCategory } from './schemas';
import { getPhaseFormSchemaId } from './utils/getPhaseFormSchemaId';

export const getProcessCategories = async ({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: User | undefined;
}): Promise<ProcessCategory[]> => {
  let phaseLoadError: NotFoundError | ValidationError | undefined;
  try {
    // The DB load is viewer-independent, so cache it under `[id, 'categories:v2']`.
    // The access check stays outside the cache, so a hit can never bypass
    // authorization.
    const loaded = await cache({
      type: 'decision',
      params: [processInstanceId, 'categories:v2'],
      fetch: async () => {
        const instance = await db.query.processInstances.findFirst({
          where: { id: processInstanceId },
        });
        if (!instance) {
          return undefined;
        }
        let phases: Awaited<ReturnType<typeof getPhases>>;
        try {
          phases = await getPhases({ instance });
        } catch (error) {
          // A broken form link must show, after the access check like the conflict below.
          if (
            error instanceof NotFoundError ||
            error instanceof ValidationError
          ) {
            return { instance, phaseLoadError: error };
          }
          throw error;
        }
        // A deleted phase leaves its form row behind, so read only the forms a phase or proposal still uses.
        let phaseFormIds: string[];
        try {
          phaseFormIds = [
            ...new Set(
              phases.flatMap((phase) => {
                const formSchemaId = getPhaseFormSchemaId({
                  phase,
                  type: 'proposal',
                });
                return formSchemaId ? [formSchemaId] : [];
              }),
            ),
          ];
        } catch (error) {
          // Returned, not thrown, so that a caller without access gets the access error and not this one.
          if (error instanceof ConflictError) {
            return { instance, conflictMessage: error.message };
          }
          throw error;
        }
        const forms = await db
          .select({ schema: formSchemas.schema })
          .from(formSchemas)
          .where(
            and(
              eq(formSchemas.processInstanceId, processInstanceId),
              or(
                inArray(formSchemas.id, phaseFormIds),
                inArray(
                  formSchemas.id,
                  db
                    .select({ id: proposals.formSchemaId })
                    .from(proposals)
                    .where(eq(proposals.processInstanceId, processInstanceId)),
                ),
              ),
            ),
          )
          .orderBy(asc(formSchemas.createdAt));
        return { instance, forms };
      },
      options: {
        // An app write cannot fix the broken links, and a fix by hand does not invalidate the cache.
        skipCacheWrite: (result) =>
          result !== undefined &&
          ('conflictMessage' in result || 'phaseLoadError' in result),
      },
    });

    if (!loaded) {
      return [];
    }
    const { instance } = loaded;

    // Run access check and taxonomy lookup in parallel — they're independent
    const [proposalTaxonomy] = await Promise.all([
      db.query.taxonomies.findFirst({
        where: { name: 'proposal' },
        with: {
          taxonomyTerms: true,
        },
      }),
      assertInstanceProfileAccess({
        user,
        instance: {
          profileId: instance.profileId,
          ownerProfileId: instance.ownerProfileId,
        },
        profilePermissions: { decisions: permission.READ },
        orgFallbackPermissions: { decisions: permission.READ },
      }),
    ]);

    if ('phaseLoadError' in loaded) {
      phaseLoadError = loaded.phaseLoadError;
      throw phaseLoadError;
    }
    if ('conflictMessage' in loaded) {
      throw new ConflictError(loaded.conflictMessage);
    }
    const { forms } = loaded;

    // The new admin keeps a phase's choices in its form, the legacy builder in config.categories.
    const labels = [
      ...(
        (instance.instanceData as DecisionInstanceData).config?.categories ?? []
      ).map((category) => category.label),
      ...forms.flatMap(({ schema }) =>
        isFormJsonSchema(schema)
          ? parseSchemaOptions(schema.properties?.category).map((option) =>
              String(option.value),
            )
          : [],
      ),
    ];

    if (labels.length === 0) {
      return [];
    }

    if (!proposalTaxonomy) {
      return [];
    }

    // Find matching taxonomy terms for the categories
    const categories: ProcessCategory[] = [];
    const seenTermUris = new Set<string>();

    for (const label of labels) {
      // Same slug helper term creation uses, so accented/unicode labels resolve
      // (see categoryTermUri). A hand-rolled regex here would strip accents the
      // strict slugify folds, silently dropping the category.
      const expectedTermUri = categoryTermUri(label);
      if (seenTermUris.has(expectedTermUri)) {
        continue;
      }
      seenTermUris.add(expectedTermUri);

      const taxonomyTerm = proposalTaxonomy.taxonomyTerms.find(
        (term: { termUri: string }) => term.termUri === expectedTermUri,
      );

      if (taxonomyTerm) {
        categories.push({
          id: taxonomyTerm.id,
          name: taxonomyTerm.label,
          termUri: taxonomyTerm.termUri,
        });
      }
    }

    return categories;
  } catch (error) {
    if (
      error instanceof UnauthorizedError ||
      error instanceof ConflictError ||
      error === phaseLoadError
    ) {
      throw error;
    }
    logger.error('Error getting process categories', { error });
    return [];
  }
};
