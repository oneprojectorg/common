'use client';

import type { ProcessNoun, ProposalTemplateSchema } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { LocalCollaborativeDocProvider } from '../../collaboration';
import { compileProposalSchema } from '../forms/proposal';
import { ProposalFormRenderer } from '../proposalEditor/ProposalFormRenderer';
import type { ProposalDraftFields } from '../proposalEditor/useProposalDraft';
import { ensureTitleField } from '../proposalTemplate';
import { PhasePreviewDialog } from './PhasePreviewDialog';

const EMPTY_FORM: ProposalTemplateSchema = { type: 'object', properties: {} };

const EMPTY_DRAFT: ProposalDraftFields = {
  title: '',
  category: [],
  budget: null,
  location: null,
};

/**
 * Opens the proposal form as a participant will see it, to try before it goes
 * out. The fields are the participant's own, bound to a document that lives
 * only in the dialog: nothing typed is saved, and closing the dialog clears it.
 */
export function PhaseFormPreview({
  noun,
  form = EMPTY_FORM,
  decisionProfileId,
}: {
  noun: ProcessNoun;
  /** The form as it stands in the editor, unsaved changes included. */
  form?: ProposalTemplateSchema;
  /** Scopes the location field's boundary to this decision. */
  decisionProfileId: string | null;
}) {
  const t = useTranslations();

  return (
    <PhasePreviewDialog
      formWidth="proposal"
      title={t('decisions.processAdmin.formPreviewTitle', { noun })}
      description={t('decisions.processAdmin.formPreviewDescription', {
        noun,
      })}
    >
      <LocalCollaborativeDocProvider>
        <PreviewFields form={form} decisionProfileId={decisionProfileId} />
      </LocalCollaborativeDocProvider>
    </PhasePreviewDialog>
  );
}

function PreviewFields({
  form,
  decisionProfileId,
}: {
  form: ProposalTemplateSchema;
  decisionProfileId: string | null;
}) {
  const t = useTranslations();
  const untitled = t('decisions.processBuilder.untitledField');
  // The editor always shows a Title row, even before the form has one saved.
  const fields = compileProposalSchema(
    ensureTitleField(form, t('decisions.processBuilder.proposalTitleLabel')),
  ).map((field) =>
    field.isSystem || field.schema.title?.trim()
      ? field
      : { ...field, schema: { ...field.schema, title: untitled } },
  );

  return (
    <ProposalFormRenderer
      fields={fields}
      draft={EMPTY_DRAFT}
      decisionProfileId={decisionProfileId}
      onFieldChange={ignoreChange}
    />
  );
}

/** The preview keeps what is typed in its own document and reports it nowhere. */
function ignoreChange() {}
