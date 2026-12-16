'use client';

import { linkifyText } from '@/utils/linkDetection';
import type { LocationData, ProposalTemplateSchema } from '@op/common/client';
import { Header3 } from '@op/sense/Header';
// viewerStyles subpath, not the @op/sense/RichTextEditor barrel: the barrel
// re-exports a hook (useEffect) and importing it from a server-rendered tree
// breaks the RSC build. Keep this subpath import — it has regressed before.
import { viewerProseStyles } from '@op/sense/RichTextEditor/viewerStyles';
import { useMemo } from 'react';

import { ProposalHtmlContent } from './ProposalHtmlContent';
import { compileProposalSchema } from './forms/proposal';
import type { FieldDescriptor } from './forms/types';
import { LocationMapView } from './location/LocationMapView';
import { isTemplateFieldShown } from './proposalExportFields';

interface ProposalContentRendererProps {
  /** The proposal template schema (from processSchema or instanceData). */
  proposalTemplate: ProposalTemplateSchema;
  /** Pre-rendered HTML per fragment key (from getProposal). */
  htmlContent?: Record<string, string>;
  /** Structured location value, rendered as a read-only map for location fields. */
  location?: LocationData | null;
  /** Optional translated field titles and descriptions keyed by field key. */
  translatedMeta?: {
    fieldTitles: Record<string, string>;
    fieldDescriptions: Record<string, string>;
  } | null;
  /** Export field keys of the fields to show. Omit to show every field. */
  shownFieldKeys?: ReadonlySet<string>;
}

/**
 * Template-aware proposal content renderer for read-only viewing.
 *
 * Uses {@link compileProposalSchema} to derive field descriptors from the
 * proposal template, then renders each dynamic field with its pre-rendered
 * HTML content. System fields (title, budget, category) are skipped here
 * — they are rendered by the parent layout (e.g. ProposalView header).
 */
export function ProposalContentRenderer({
  proposalTemplate,
  htmlContent,
  location,
  translatedMeta,
  shownFieldKeys,
}: ProposalContentRendererProps) {
  const dynamicFields = useMemo(() => {
    if (!proposalTemplate) {
      return [];
    }
    return compileProposalSchema(proposalTemplate).filter(
      (field) =>
        !field.isSystem && isTemplateFieldShown({ shownFieldKeys, field }),
    );
  }, [proposalTemplate, shownFieldKeys]);

  if (dynamicFields.length === 0) {
    return null;
  }

  return (
    <div className="space-y-10">
      {dynamicFields.map((field) => {
        const translatedTitle = translatedMeta?.fieldTitles[field.key];
        const translatedDescription =
          translatedMeta?.fieldDescriptions[field.key];

        // Location is structured data, not HTML — render it as a read-only map.
        if (field.format === 'location') {
          return (
            <FieldChrome
              key={field.key}
              field={field}
              translatedTitle={translatedTitle}
              translatedDescription={translatedDescription}
            >
              <LocationMapView value={location ?? null} />
            </FieldChrome>
          );
        }

        return (
          <ViewField
            key={field.key}
            field={field}
            html={htmlContent?.[field.key]}
            translatedTitle={translatedTitle}
            translatedDescription={translatedDescription}
          />
        );
      })}
    </div>
  );
}

/**
 * Title + description chrome shared by field renderers, wrapping arbitrary
 * field content (HTML, a map, etc.).
 */
function FieldChrome({
  field,
  translatedTitle,
  translatedDescription,
  children,
}: {
  field: FieldDescriptor;
  translatedTitle?: string;
  translatedDescription?: string;
  children: React.ReactNode;
}) {
  const { schema } = field;
  const title = translatedTitle ?? schema.title;
  const description = translatedDescription ?? schema.description;

  return (
    <div className="flex flex-col gap-2">
      {(title || description) && (
        <div className="flex flex-col gap-2">
          {title && <Header3 dir="auto">{title}</Header3>}
          {description && (
            // The anchor treatment `FieldDescription` gives its links, for a
            // paragraph that isn't one: a colour-only link fails axe.
            <p
              dir="auto"
              className="text-sm [&>a]:underline [&>a]:underline-offset-4"
            >
              {linkifyText(description)}
            </p>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

/**
 * Renders a single field in view mode: label + description chrome,
 * then the pre-rendered HTML content for that fragment.
 */
function ViewField({
  field,
  html,
  translatedTitle,
  translatedDescription,
}: {
  field: FieldDescriptor;
  html: string | undefined;
  translatedTitle?: string;
  translatedDescription?: string;
}) {
  return (
    <FieldChrome
      field={field}
      translatedTitle={translatedTitle}
      translatedDescription={translatedDescription}
    >
      {html ? (
        <ProposalHtmlContent html={html} />
      ) : (
        <div className={viewerProseStyles}>
          <p className="text-muted-foreground italic">—</p>
        </div>
      )}
    </FieldChrome>
  );
}
