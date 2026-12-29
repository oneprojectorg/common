'use client';

import type { ExternalBallotScanDetail } from '@op/common/client';
import { Checkbox } from '@op/sense/Checkbox';
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@op/sense/Field';
import { Input } from '@op/sense/Input';
import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { cn } from '@op/sense/lib/utils';
import { useId } from 'react';

import { useTranslations } from '@/lib/i18n';

import { hasChoiceIssue, hasSheetNumberIssue } from './externalBallotScanCopy';
import {
  type ReadingDraft,
  type ReadingDraftProblem,
  TWO_CIRCLES,
} from './readingDraft';

export interface BallotCategory {
  id: string;
  name: string;
}

/**
 * The reading of one scan as fields the admin corrects before counting: the
 * sheet number, the category when the decision has them, and the choices of
 * the ballot its number belongs to.
 */
export const ReadingFields = ({
  scan,
  categories,
  draft,
  problems,
  onChange,
}: {
  scan: ExternalBallotScanDetail;
  categories: BallotCategory[];
  draft: ReadingDraft;
  problems: ReadingDraftProblem[];
  onChange: (draft: ReadingDraft) => void;
}) => {
  const t = useTranslations('paperBallot');
  const sheetNumberId = useId();
  const sheetNumberHelpId = useId();
  const categoryId = useId();
  const snapshot = scan.batch?.snapshot;
  const isSheetNumberInvalid =
    problems.includes('sheetNumber') || hasSheetNumberIssue(scan.issues);
  const areChoicesInvalid =
    problems.some((problem) => problem !== 'sheetNumber') ||
    hasChoiceIssue(scan.issues);

  let sheetNumberHelp = t('sheetNumberUnreadHint');
  if (problems.includes('sheetNumber')) {
    sheetNumberHelp = t('issueSheetNumberDigits');
  } else if ((scan.reading?.sheetNumber.value ?? null) !== null) {
    sheetNumberHelp = t('sheetNumberReadHint');
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field className="min-w-0 gap-1.5">
          <FieldLabel htmlFor={sheetNumberId}>
            {t('sheetNumberLabel')}
          </FieldLabel>
          <Input
            id={sheetNumberId}
            className="tracking-wider tabular-nums"
            inputMode="numeric"
            maxLength={6}
            autoComplete="off"
            dir="ltr"
            value={draft.sheetNumber}
            aria-invalid={isSheetNumberInvalid || undefined}
            aria-describedby={sheetNumberHelpId}
            onChange={(event) =>
              onChange({ ...draft, sheetNumber: event.target.value.trim() })
            }
          />
          <FieldDescription
            id={sheetNumberHelpId}
            aria-live="polite"
            className={cn(
              problems.includes('sheetNumber') && 'text-destructive',
            )}
          >
            {sheetNumberHelp}
          </FieldDescription>
        </Field>
        {categories.length > 0 ? (
          <Field className="min-w-0 gap-1.5">
            <FieldLabel htmlFor={categoryId}>{t('categoryLabel')}</FieldLabel>
            <NativeSelect
              id={categoryId}
              className="w-full"
              value={draft.categoryId}
              onChange={(event) =>
                onChange({ ...draft, categoryId: event.target.value })
              }
            >
              <NativeSelectOption value="">
                {t('noCategoryOption')}
              </NativeSelectOption>
              {categories.map(({ id, name }) => (
                <NativeSelectOption key={id} value={id}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </div>
      {snapshot ? (
        <FieldSet className="gap-3">
          <FieldLegend>
            {snapshot.isRanked ? t('choicesLegend') : t('markedLegend')}
          </FieldLegend>
          {snapshot.isRanked ? (
            <RankedChoices
              proposals={snapshot.proposals}
              ranks={draft.ranks}
              isInvalid={areChoicesInvalid}
              onChange={(ranks) => onChange({ ...draft, ranks })}
            />
          ) : (
            <MarkedChoices
              proposals={snapshot.proposals}
              marked={draft.marked}
              isInvalid={areChoicesInvalid}
              onChange={(marked) => onChange({ ...draft, marked })}
            />
          )}
        </FieldSet>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('choicesNeedNumber')}
        </p>
      )}
    </div>
  );
};

type SnapshotProposal = NonNullable<
  ExternalBallotScanDetail['batch']
>['snapshot']['proposals'][number];

const RankedChoices = ({
  proposals,
  ranks,
  isInvalid,
  onChange,
}: {
  proposals: SnapshotProposal[];
  ranks: string[];
  isInvalid: boolean;
  onChange: (ranks: string[]) => void;
}) => {
  const t = useTranslations('paperBallot');
  const baseId = useId();

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {ranks.map((value, index) => {
        const id = `${baseId}-${index}`;

        return (
          <Field key={id} className="min-w-0 gap-1.5">
            <FieldLabel htmlFor={id}>
              {t('rankOrdinal', { rank: index + 1 })}
            </FieldLabel>
            <NativeSelect
              id={id}
              className="w-full"
              value={value}
              aria-invalid={
                (isInvalid && value !== '') ||
                value === TWO_CIRCLES ||
                undefined
              }
              onChange={(event) =>
                onChange(
                  ranks.map((rank, rankIndex) =>
                    rankIndex === index ? event.target.value : rank,
                  ),
                )
              }
            >
              <NativeSelectOption value="">
                {t('noChoiceOption')}
              </NativeSelectOption>
              {value === TWO_CIRCLES ? (
                <NativeSelectOption value={TWO_CIRCLES}>
                  {t('twoCirclesOption')}
                </NativeSelectOption>
              ) : null}
              {proposals.map((proposal) => (
                <NativeSelectOption key={proposal.id} value={proposal.id}>
                  {t('proposalOption', {
                    shortCode: proposal.shortCode,
                    title: proposal.title,
                  })}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        );
      })}
    </div>
  );
};

const MarkedChoices = ({
  proposals,
  marked,
  isInvalid,
  onChange,
}: {
  proposals: SnapshotProposal[];
  marked: string[];
  isInvalid: boolean;
  onChange: (marked: string[]) => void;
}) => {
  const baseId = useId();

  return (
    <div className="flex flex-col gap-2">
      {proposals.map((proposal) => {
        const id = `${baseId}-${proposal.id}`;
        const isMarked = marked.includes(proposal.id);

        return (
          <Field key={proposal.id} orientation="horizontal" className="gap-2">
            <Checkbox
              id={id}
              checked={isMarked}
              aria-invalid={(isInvalid && isMarked) || undefined}
              onCheckedChange={(checked) =>
                onChange(
                  checked
                    ? [...marked, proposal.id]
                    : marked.filter((proposalId) => proposalId !== proposal.id),
                )
              }
            />
            <FieldLabel htmlFor={id} className="font-normal">
              <span className="tabular-nums">{proposal.shortCode}.</span>{' '}
              <bdi>{proposal.title}</bdi>
            </FieldLabel>
          </Field>
        );
      })}
    </div>
  );
};
