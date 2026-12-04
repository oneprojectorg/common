'use client';

import type { XFormatPropertySchema } from '@op/common/client';
import { Accordion } from '@op/sense/Accordion';
import { Sortable } from '@op/sense/Sortable';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { SingleSelectCriterionConfig } from '../ProcessBuilder/stepContent/rubric/RubricCriterionCard';
import { FieldCardDropIndicator } from '../ProcessBuilder/stepContent/template/FieldCard';
import {
  type CriterionView,
  type RubricCriterionType,
  type RubricTemplateSchema,
  type RubricUpdate,
  addCriterion,
  changeCriterionType,
  ensureOverallRecommendationLast,
  getCriteria,
  getCriterionErrors,
  getCriterionSchema,
  getCriterionType,
  removeCriterion,
  reorderCriteria,
  setCriterionRequired,
  setRatingMaximum,
  setSelectOptions,
  updateCriterionDescription,
  updateCriterionJsonSchema,
  updateCriterionLabel,
  updateScoreLabel,
} from '../rubricTemplate';
import { AdminEmptyState } from './AdminEmptyState';
import { RubricAddFieldMenu } from './RubricAddFieldMenu';
import { RubricFieldBasics, type RubricFieldType } from './RubricFieldBasics';
import {
  RubricFieldDragPreview,
  RubricFieldItem,
  RubricLockedField,
} from './RubricFieldItem';
import { RubricRatingSettings } from './RubricRatingSettings';

type TypeSettings = Partial<
  Record<RubricCriterionType, Partial<XFormatPropertySchema>>
>;

/** The review form of a phase: the fields a reviewer answers, in order. */
export function PhaseRubricEditor({
  rubric,
  disabled,
  onChange,
}: {
  rubric: RubricTemplateSchema;
  disabled: boolean;
  onChange: (update: RubricUpdate) => void;
}) {
  const t = useTranslations();
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [newId, setNewId] = useState<string | null>(null);
  const clearNewId = useCallback(() => setNewId(null), []);
  // A field shows its errors once focus has left it.
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // What a field had before its type changed, so switching back restores it.
  const stashedSettings = useRef(new Map<string, TypeSettings>());
  const addRef = useRef<HTMLButtonElement>(null);
  // Set on delete and taken after the render, which may swap the list's button for the empty state's.
  const [shouldFocusAdd, setShouldFocusAdd] = useState(false);
  const criteria = getCriteria(rubric);
  const untitled = t('decisions.processBuilder.untitledField');
  const choiceLabels = [t('Yes'), t('Maybe'), t('No')];

  const add = (type: RubricFieldType) => {
    const id = crypto.randomUUID().slice(0, 8);
    onChange((current) =>
      ensureOverallRecommendationLast(
        setCriterionRequired(
          addCriterion(current, id, type, '', choiceLabels),
          id,
          true,
        ),
      ),
    );
    setOpenIds([id]);
    setNewId(id);
  };

  const remove = (id: string) => {
    onChange((current) => removeCriterion(current, id));
    setCheckedIds((current) => withMember(current, id, false));
    stashedSettings.current.delete(id);
    setShouldFocusAdd(true);
  };

  useEffect(() => {
    if (shouldFocusAdd) {
      addRef.current?.focus();
      setShouldFocusAdd(false);
    }
  }, [shouldFocusAdd]);

  const changeType = (id: string, type: RubricCriterionType) => {
    const from = getCriterionType(rubric, id);
    const schema = getCriterionSchema(rubric, id);
    const stash = stashedSettings.current.get(id) ?? {};
    if (schema && (from === 'scored' || from === 'single_select')) {
      stash[from] =
        from === 'scored'
          ? { maximum: schema.maximum, oneOf: schema.oneOf }
          : { oneOf: schema.oneOf };
      stashedSettings.current.set(id, stash);
    }
    const stashed = stash[type];
    onChange((current) => {
      const next = changeCriterionType(current, id, type, choiceLabels);
      return stashed ? updateCriterionJsonSchema(next, id, stashed) : next;
    });
  };

  if (criteria.length === 0) {
    return (
      <AdminEmptyState
        title={t('decisions.processAdmin.rubricEmptyTitle')}
        description={t(
          disabled
            ? 'decisions.processAdmin.rubricEmptyLockedDescription'
            : 'decisions.processAdmin.rubricEmptyDescription',
        )}
        action={
          disabled ? null : (
            <RubricAddFieldMenu ref={addRef} isPrimary onAdd={add} />
          )
        }
      />
    );
  }

  if (disabled) {
    return (
      <div className="flex flex-col gap-3">
        {criteria.map((criterion) => (
          <RubricLockedField
            key={criterion.id}
            label={criterion.label || untitled}
            isRequired={criterion.required}
          />
        ))}
      </div>
    );
  }

  const renderSettings = (criterion: CriterionView) => {
    switch (criterion.criterionType) {
      case 'scored':
        return (
          <RubricRatingSettings
            criterion={criterion}
            onMaximumChange={(maximum) =>
              onChange((current) =>
                setRatingMaximum(current, criterion.id, maximum),
              )
            }
            onScoreLabelChange={(score, label) =>
              onChange((current) =>
                updateScoreLabel(current, criterion.id, score, label),
              )
            }
          />
        );
      case 'single_select':
        return (
          <SingleSelectCriterionConfig
            criterion={criterion}
            onUpdateOptions={(options) =>
              onChange((current) =>
                setSelectOptions(current, criterion.id, options),
              )
            }
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Accordion
        value={openIds}
        onValueChange={(open) => setOpenIds(open.map(String))}
        className="gap-3"
      >
        <Sortable
          items={criteria}
          onChange={(items) =>
            onChange((current) =>
              reorderCriteria(
                current,
                items.map((item) => item.id),
              ),
            )
          }
          dragTrigger="handle"
          getItemLabel={(criterion) => criterion.label || untitled}
          className="gap-3"
          renderDragPreview={([criterion]) =>
            criterion ? (
              <RubricFieldDragPreview label={criterion.label || untitled} />
            ) : null
          }
          renderDropIndicator={FieldCardDropIndicator}
          aria-label={t('decisions.processAdmin.rubricFieldsLabel')}
        >
          {(criterion, controls) => (
            <RubricFieldItem
              id={criterion.id}
              label={criterion.label || untitled}
              isRequired={criterion.required}
              controls={controls}
              errors={
                checkedIds.has(criterion.id)
                  ? getCriterionErrors(criterion)
                  : []
              }
              isNew={criterion.id === newId}
              onNewComplete={clearNewId}
              onBlur={() =>
                setCheckedIds((current) =>
                  withMember(current, criterion.id, true),
                )
              }
              onRequiredChange={(isRequired) =>
                onChange((current) =>
                  setCriterionRequired(current, criterion.id, isRequired),
                )
              }
              onDelete={() => remove(criterion.id)}
            >
              <RubricFieldBasics
                criterion={criterion}
                onLabelChange={(label) =>
                  onChange((current) =>
                    updateCriterionLabel(current, criterion.id, label),
                  )
                }
                onTypeChange={(type) => changeType(criterion.id, type)}
                onDescriptionChange={(description) =>
                  onChange((current) =>
                    updateCriterionDescription(
                      current,
                      criterion.id,
                      description || undefined,
                    ),
                  )
                }
              />
              {renderSettings(criterion)}
            </RubricFieldItem>
          )}
        </Sortable>
      </Accordion>
      <RubricAddFieldMenu ref={addRef} onAdd={add} />
    </div>
  );
}

function withMember(
  members: ReadonlySet<string>,
  member: string,
  isMember: boolean,
) {
  if (members.has(member) === isMember) {
    return members;
  }
  const next = new Set(members);
  if (isMember) {
    next.add(member);
  } else {
    next.delete(member);
  }
  return next;
}
