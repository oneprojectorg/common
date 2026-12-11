import { cache } from '@op/cache';
import { db } from '@op/db/client';
import { logger } from '@op/logging';
import { User } from '@op/supabase/lib';
import { permission } from 'access-zones';

import { UnauthorizedError } from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { parseSchemaOptions } from './proposalDataSchema';
import { categoryTermUri } from './proposalTaxonomy';
import { isProposalTemplate } from './readProposalTemplate';
import type { DecisionInstanceData, ProcessCategory } from './schemas';

export const getProcessCategories = async ({
  processInstanceId,
  user,
}: {
  processInstanceId: string;
  user: User | undefined;
}): Promise<ProcessCategory[]> => {
  try {
    // The DB load is viewer-independent, so cache it under `[id, 'categories:v2']`.
    // The access check stays outside the cache, so a hit can never bypass
    // authorization.
    const loaded = await cache({
      type: 'decision',
      params: [processInstanceId, 'categories:v2'],
      fetch: async () => {
        const [instance, forms] = await Promise.all([
          db.query.processInstances.findFirst({
            where: { id: processInstanceId },
          }),
          db.query.formSchemas.findMany({
            where: { processInstanceId },
            columns: { schema: true },
            orderBy: { createdAt: 'asc' },
          }),
        ]);
        return instance ? { instance, forms } : undefined;
      },
    });

    if (!loaded) {
      return [];
    }
    const { instance, forms } = loaded;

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

    // The new admin keeps a phase's choices in its form, the legacy builder in config.categories.
    const labels = [
      ...(
        (instance.instanceData as DecisionInstanceData).config?.categories ?? []
      ).map((category) => category.label),
      ...forms.flatMap(({ schema }) =>
        isProposalTemplate(schema)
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
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    logger.error('Error getting process categories', { error });
    return [];
  }
};
