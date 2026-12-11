import { and, db, eq } from '@op/db/client';
import { EntityType, processInstances, profiles } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import type { TranslatableEntry, TranslationResult } from '@op/translation';
import type { JSONContent } from '@tiptap/core';
import { generateHTML } from '@tiptap/html';
import { permission } from 'access-zones';

import { NotFoundError } from '../../utils';
import { assertInstanceProfileAccess } from '../access';
import { getPhases } from '../decision/instancePhases';
import type {
  DecisionInstanceData,
  PhaseInstanceData,
} from '../decision/schemas/instanceData';
import { serverExtensions } from '../decision/tiptapExtensions';
import { getInstanceCurrentPhase } from '../decision/utils/instance';
import type { SupportedLocale } from './locales';
import { runTranslateBatch } from './runTranslateBatch';

type DecisionTranslationResult = {
  name?: string;
  headline?: string;
  phaseDescription?: string;
  additionalInfo?: string;
  description?: string;
  overviewHeadline?: string;
  overviewDescription?: string;
  overviewBody?: string;
  phases: Array<{ id: string; name: string }>;
  sourceLocale: string;
  targetLocale: SupportedLocale;
};

/**
 * Translates a decision's name, its current-phase content (headline,
 * description, additionalInfo, phase names), the process-level description, and
 * the authored overview content (headline, description, body) into the target
 * locale via DeepL with cache-through semantics.
 */
export async function translateDecision({
  decisionProfileId,
  targetLocale,
  user,
}: {
  decisionProfileId: string;
  targetLocale: SupportedLocale;
  user: User | undefined;
}): Promise<DecisionTranslationResult> {
  const instances = await db
    .select({
      id: processInstances.id,
      name: profiles.name,
      description: processInstances.description,
      instanceData: processInstances.instanceData,
      currentStateId: processInstances.currentStateId,
      profileId: processInstances.profileId,
      ownerProfileId: processInstances.ownerProfileId,
    })
    .from(processInstances)
    .innerJoin(profiles, eq(processInstances.profileId, profiles.id))
    .where(
      and(
        eq(profiles.id, decisionProfileId),
        eq(profiles.type, EntityType.DECISION),
      ),
    )
    .limit(1);

  const [processInstance] = instances;

  if (!processInstance) {
    throw new NotFoundError('Decision profile', decisionProfileId);
  }

  // Before the batch: a rejected caller must not spend a translation or write the cache.
  await assertInstanceProfileAccess({
    user,
    instance: {
      profileId: processInstance.profileId,
      ownerProfileId: processInstance.ownerProfileId,
    },
    profilePermissions: { decisions: permission.READ },
    orgFallbackPermissions: { decisions: permission.READ },
  });

  const phases = await getPhases({ instance: processInstance });

  const instanceData =
    processInstance.instanceData as DecisionInstanceData | null;
  const entries = buildEntries(
    decisionProfileId,
    instanceData,
    phases,
    processInstance.currentStateId,
    processInstance.description,
    processInstance.name,
  );

  if (entries.length === 0) {
    return { phases: [], sourceLocale: '', targetLocale };
  }

  const results = await runTranslateBatch(entries, targetLocale);

  return parseResults(results, decisionProfileId, targetLocale);
}

/**
 * Render a TipTap JSON string to HTML for translation.
 * Falls back to the raw string if content is not valid JSON (plain text).
 * Throws if JSON parses but HTML rendering fails, to avoid caching corrupt data.
 */
function renderTipTapToHtml(content: string): string {
  let parsed: JSONContent;
  try {
    parsed = JSON.parse(content) as JSONContent;
  } catch {
    return content;
  }
  return generateHTML(parsed, serverExtensions);
}

/**
 * Render an overview body to HTML for translation. The body is a TipTap JSON
 * doc (new content) or a string (legacy HTML / JSON string); both are read.
 */
function renderBodyToHtml(content: string | JSONContent): string {
  if (typeof content === 'string') {
    return renderTipTapToHtml(content);
  }
  return generateHTML(content, serverExtensions);
}

function buildEntries(
  decisionProfileId: string,
  instanceData: DecisionInstanceData | null,
  phases: readonly PhaseInstanceData[],
  currentStateId: string | null,
  processDescription: string | null,
  processName: string,
): TranslatableEntry[] {
  const prefix = `decision:${decisionProfileId}`;
  const entries: TranslatableEntry[] = [];

  if (processName) {
    entries.push({ contentKey: `${prefix}:name`, text: processName });
  }

  const currentPhase = getInstanceCurrentPhase({ phases, currentStateId });

  if (currentPhase?.headline) {
    entries.push({
      contentKey: `${prefix}:headline`,
      text: currentPhase.headline,
    });
  }
  if (currentPhase?.description) {
    entries.push({
      contentKey: `${prefix}:phaseDescription`,
      text: currentPhase.description,
    });
  }
  if (currentPhase?.additionalInfo) {
    entries.push({
      contentKey: `${prefix}:additionalInfo`,
      text: renderTipTapToHtml(currentPhase.additionalInfo),
    });
  }

  for (const phase of phases) {
    if (phase.name) {
      entries.push({
        contentKey: `${prefix}:phase:${phase.phaseId}:name`,
        text: phase.name,
      });
    }
  }

  if (processDescription) {
    entries.push({
      contentKey: `${prefix}:description`,
      text: processDescription,
    });
  }

  const overview = instanceData?.overview;
  if (overview?.headline) {
    entries.push({
      contentKey: `${prefix}:overviewHeadline`,
      text: overview.headline,
    });
  }
  if (overview?.description) {
    entries.push({
      contentKey: `${prefix}:overviewDescription`,
      text: overview.description,
    });
  }
  if (overview?.body) {
    entries.push({
      contentKey: `${prefix}:overviewBody`,
      text: renderBodyToHtml(overview.body),
    });
  }

  return entries;
}

function parseResults(
  results: TranslationResult[],
  decisionProfileId: string,
  targetLocale: SupportedLocale,
): DecisionTranslationResult {
  const prefix = `decision:${decisionProfileId}:`;
  const phasePrefix = `${prefix}phase:`;
  let name: string | undefined;
  let headline: string | undefined;
  let phaseDescription: string | undefined;
  let additionalInfo: string | undefined;
  let description: string | undefined;
  let overviewHeadline: string | undefined;
  let overviewDescription: string | undefined;
  let overviewBody: string | undefined;
  const phases: Array<{ id: string; name: string }> = [];
  let sourceLocale = '';

  for (const result of results) {
    const key = result.contentKey.startsWith(prefix)
      ? result.contentKey.slice(prefix.length)
      : result.contentKey;

    if (key === 'name') {
      name = result.translatedText;
    } else if (key === 'headline') {
      headline = result.translatedText;
    } else if (key === 'phaseDescription') {
      phaseDescription = result.translatedText;
    } else if (key === 'additionalInfo') {
      additionalInfo = result.translatedText;
    } else if (key === 'description') {
      description = result.translatedText;
    } else if (key === 'overviewHeadline') {
      overviewHeadline = result.translatedText;
    } else if (key === 'overviewDescription') {
      overviewDescription = result.translatedText;
    } else if (key === 'overviewBody') {
      overviewBody = result.translatedText;
    } else if (
      result.contentKey.startsWith(phasePrefix) &&
      result.contentKey.endsWith(':name')
    ) {
      const id = result.contentKey.slice(phasePrefix.length, -':name'.length);
      phases.push({ id, name: result.translatedText });
    }

    if (!sourceLocale && result.sourceLocale) {
      sourceLocale = result.sourceLocale;
    }
  }

  return {
    name,
    headline,
    phaseDescription,
    additionalInfo,
    description,
    overviewHeadline,
    overviewDescription,
    overviewBody,
    phases,
    sourceLocale,
    targetLocale,
  };
}
