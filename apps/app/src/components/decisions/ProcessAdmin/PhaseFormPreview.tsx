'use client';

import type { FormJsonSchema, ProcessNoun } from '@op/common/client';

import { useTranslations } from '@/lib/i18n';

import { LocalCollaborativeDocProvider } from '../../collaboration';
import { compileProposalSchema } from '../forms/proposal';
import { ProposalFormRenderer } from '../proposalEditor/ProposalFormRenderer';
import type { ProposalDraftFields } from '../proposalEditor/useProposalDraft';
import { ensureTitleField } from '../proposalFormSchema';
import { PhasePreviewDialog } from './PhasePreviewDialog';

const EMPTY_FORM: FormJsonSchema = { type: 'object', properties: {} };

const EMPTY_DRAFT: ProposalDraftFields = {
  title: '',
  category: [],
  budget: null,
  location: null,
};

/** The proposal form as a participant sees it. Nothing typed is saved. */
export function PhaseFormPreview({
  noun,
  form = EMPTY_FORM,
  decisionProfileId,
}: {
  noun: ProcessNoun;
  /** The form as it stands in the editor, unsaved changes included. */
  form?: FormJsonSchema;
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
  form: FormJsonSchema;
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

function ignoreChange() {}
