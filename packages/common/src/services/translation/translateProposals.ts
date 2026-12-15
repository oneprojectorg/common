import { and, db, eq, inArray, or } from '@op/db/client';
import { proposals as proposalsTable } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import type { TranslatableEntry } from '@op/translation';
import { permission } from 'access-zones';

import { assertDecisionViewAccess } from '../decision/assertDecisionViewAccess';
import { getProposalDocumentsContent } from '../decision/getProposalDocumentsContent';
import { parseProposalData } from '../decision/proposalDataSchema';
import { buildProposalListPreview } from '../decision/proposalListPreview';
import {
  getProposalReadContext,
  isProposalReadable,
} from '../decision/proposalVisibility';
import { resolveProposalTemplate } from '../decision/resolveProposalTemplate';
import type { SupportedLocale } from './locales';
import { runTranslateBatch } from './runTranslateBatch';
import type { ProposalTranslation } from './translateProposal';
import {
  flattenTranslatableFields,
  unflattenTranslatedFields,
} from './translatedFields';

const MAX_PREVIEW_LENGTH = 200;

/**
 * Translates proposal card-level content (title, category, preview text) for
 * a batch of proposals in a single DeepL call.
 */
export async function translateProposals({
  profileIds,
  targetLocale,
  user,
}: {
  profileIds: string[];
  targetLocale: SupportedLocale;
  user: User | undefined;
}): Promise<{
  translations: Record<string, ProposalTranslation>;
  sourceLocale: string;
  targetLocale: SupportedLocale;
}> {
  // 1. Bulk-fetch only the columns we need + processInstance relation
  const requestedProposals = await db.query.proposals.findMany({
    where: { profileId: { in: profileIds } },
    columns: {
      id: true,
      profileId: true,
      proposalData: true,
      formSchemaId: true,
    },
    with: {
      profile: {
        columns: {
          name: true,
        },
      },
      processInstance: {
        columns: {
          id: true,
          profileId: true,
          ownerProfileId: true,
          instanceData: true,
          processId: true,
        },
      },
    },
  });

  if (requestedProposals.length === 0) {
    return { translations: {}, sourceLocale: '', targetLocale };
  }

  // 2. Deduplicate process instances and assert read access
  const uniqueInstances = new Map<
    string,
    (typeof requestedProposals)[number]['processInstance']
  >();
  for (const p of requestedProposals) {
    if (!uniqueInstances.has(p.processInstance.id)) {
      uniqueInstances.set(p.processInstance.id, p.processInstance);
    }
  }

  const accessUser = user ? { id: user.id } : undefined;
  const readableByInstance = await Promise.all(
    [...uniqueInstances.values()].map(async (instance) => {
      const decisionRoles = await assertDecisionViewAccess({
        user: accessUser,
        instance,
        orgFallbackPermissions: [
          { decisions: permission.READ },
          { decisions: permission.ADMIN },
        ],
      });
      return and(
        eq(proposalsTable.processInstanceId, instance.id),
        isProposalReadable(
          proposalsTable,
          getProposalReadContext({ user: accessUser, decisionRoles }),
        ),
      );
    }),
  );

  const readableIds = new Set(
    (
      await db
        .select({ id: proposalsTable.id })
        .from(proposalsTable)
        .where(
          and(
            inArray(
              proposalsTable.id,
              requestedProposals.map(({ id }) => id),
            ),
            or(...readableByInstance),
          ),
        )
    ).map(({ id }) => id),
  );
  const proposals = requestedProposals.filter(({ id }) => readableIds.has(id));

  if (proposals.length === 0) {
    return { translations: {}, sourceLocale: '', targetLocale };
  }

  // A proposal with its own form reads under it, the rest under the instance's.
  const templateKeyOf = (proposal: (typeof proposals)[number]) =>
    proposal.formSchemaId ?? proposal.processInstance.id;
  const templateSources = new Map(
    proposals.map((proposal) => [templateKeyOf(proposal), proposal]),
  );
  const templates = new Map(
    await Promise.all(
      [...templateSources].map(
        async ([templateKey, { formSchemaId, processInstance }]) =>
          [
            templateKey,
            await resolveProposalTemplate(
              processInstance.instanceData,
              processInstance.processId,
              formSchemaId,
            ),
          ] as const,
      ),
    ),
  );

  // 3. Batch document fetch
  const documentContentMap = await getProposalDocumentsContent(
    proposals.map((p) => ({
      id: p.id,
      proposalData: p.proposalData,
      proposalTemplate: templates.get(templateKeyOf(p)) ?? null,
    })),
    // A single unavailable document must not break the whole batch.
    { onFetchError: 'omit' },
  );

  // 4. Build translatable entries for all proposals
  const entries: TranslatableEntry[] = [];

  for (const proposal of proposals) {
    const proposalData = parseProposalData(proposal.proposalData);
    const pid = proposal.profileId;

    if (!pid) {
      continue;
    }

    // The body text the card shows, not the first fragment (the title).
    const { previewText } = buildProposalListPreview({
      documentContent: documentContentMap.get(proposal.id),
      proposalTemplate: templates.get(templateKeyOf(proposal)) ?? null,
    });
    // Already plain text: cap it without re-parsing it as HTML.
    const preview =
      previewText?.slice(0, MAX_PREVIEW_LENGTH).trim() || undefined;

    entries.push(
      ...flattenTranslatableFields(`batch:${pid}:`, {
        title: proposal.profile?.name,
        category: proposalData.category,
        preview,
      }),
    );
  }

  if (entries.length === 0) {
    return { translations: {}, sourceLocale: '', targetLocale };
  }

  // 5. Translate via DeepL with cache-through
  const results = await runTranslateBatch(entries, targetLocale);

  // 6. Build response grouped by profileId
  const translations: Record<string, ProposalTranslation> = {};
  const resultsByProfileId = new Map<string, typeof results>();
  let sourceLocale = '';

  for (const result of results) {
    const parts = result.contentKey.split(':');
    if (parts.length < 3 || parts[0] !== 'batch') {
      continue;
    }

    const profileId = parts[1];

    if (!profileId) {
      continue;
    }

    const profileResults = resultsByProfileId.get(profileId) ?? [];
    profileResults.push(result);
    resultsByProfileId.set(profileId, profileResults);

    if (!sourceLocale && result.sourceLocale) {
      sourceLocale = result.sourceLocale;
    }
  }

  for (const [profileId, profileResults] of resultsByProfileId) {
    translations[profileId] = unflattenTranslatedFields(
      `batch:${profileId}:`,
      profileResults,
    ).translated as ProposalTranslation;
  }

  return { translations, sourceLocale, targetLocale };
}
