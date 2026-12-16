'use client';

import type { ProcessNoun, ProposalTemplateSchema } from '@op/common/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import { LuEye } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { LocalCollaborativeDocProvider } from '../../collaboration';
import { compileProposalSchema } from '../forms/proposal';
import { ProposalFormRenderer } from '../proposalEditor/ProposalFormRenderer';
import type { ProposalDraftFields } from '../proposalEditor/useProposalDraft';
import { ensureTitleField } from '../proposalTemplate';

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
    <Dialog>
      <DialogTrigger
        render={<Button variant="link" size="inline" className="text-label" />}
      >
        <LuEye className="size-3.5" aria-hidden />
        {t('decisions.processAdmin.formPreview')}
      </DialogTrigger>
      <DialogContent className="overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t('decisions.processAdmin.formPreviewTitle', { noun })}
          </DialogTitle>
          <DialogDescription>
            {t('decisions.processAdmin.formPreviewDescription', { noun })}
          </DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <LocalCollaborativeDocProvider>
            <PreviewFields
              form={form}
              decisionProfileId={decisionProfileId}
            />
          </LocalCollaborativeDocProvider>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            {t('Close')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
