'use client';

import type { XFormatPropertySchema } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Sortable, type SortableItemControls } from '@op/sense/Sortable';
import { useRef, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n/routing';

import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';

import {
  RubricCriterionCard,
  RubricCriterionDragPreview,
  RubricCriterionDropIndicator,
} from '../ProcessBuilder/stepContent/rubric/RubricCriterionCard';
import {
  type CriterionView,
  type RubricCriterionType,
  type RubricTemplateSchema,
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
  setSelectOptions,
  updateCriterionDescription,
  updateCriterionJsonSchema,
  updateCriterionLabel,
  updateScoreLabel,
  updateScoredMaxPoints,
} from '../rubricTemplate';
import { AdminEmptyState } from './AdminEmptyState';

type RubricUpdate = (rubric: RubricTemplateSchema) => RubricTemplateSchema;

export function PhaseRubricEditor({
  rubric,
  disabled,
  onChange,
}: {
  rubric: RubricTemplateSchema;
  disabled: boolean;
  onChange: (update: RubricUpdate) => void;
}) {
  const t = useTranslations('decisions.processAdmin');
  const tBuilder = useTranslations('decisions.processBuilder');
  const tShared = useTranslations();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, TranslationKey[]>>(
    new Map(),
  );
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);
  // A type's settings, kept by criterion and type, come back when the admin switches back to it.
  const stashedSettings = useRef(
    new Map<string, Partial<XFormatPropertySchema>>(),
  );
  const criteria = getCriteria(rubric);

  const add = () => {
    const id = crypto.randomUUID().slice(0, 8);
    onChange((current) =>
      ensureOverallRecommendationLast(
        setCriterionRequired(
          addCriterion(current, id, 'scored', tBuilder('untitledField')),
          id,
          true,
        ),
      ),
    );
    setExpandedIds((current) => new Set(current).add(id));
    setNewIds((current) => new Set(current).add(id));
  };

  const remove = (id: string) => {
    onChange((current) => removeCriterion(current, id));
    setExpandedIds((current) => withoutItem(current, id));
    setNewIds((current) => withoutItem(current, id));
    setErrors((current) => withoutKey(current, id));
    setPendingRemoval(null);
  };

  const changeType = (id: string, type: RubricCriterionType) =>
    onChange((current) => {
      const from = getCriterionType(current, id);
      const schema = getCriterionSchema(current, id);
      if (schema && (from === 'scored' || from === 'single_select')) {
        stashedSettings.current.set(`${id}:${from}`, {
          maximum: schema.maximum,
          oneOf: schema.oneOf,
        });
      }
      const next = changeCriterionType(current, id, type, [
        tShared('Yes'),
        tShared('Maybe'),
        tShared('No'),
      ]);
      const stashed = stashedSettings.current.get(`${id}:${type}`);
      return stashed ? updateCriterionJsonSchema(next, id, stashed) : next;
    });

  const renderCard = (
    criterion: CriterionView,
    controls?: SortableItemControls,
  ) => (
    <RubricCriterionCard
      criterion={criterion}
      errors={(errors.get(criterion.id) ?? []).filter((error) =>
        getCriterionErrors(criterion).includes(error),
      )}
      controls={controls}
      disabled={disabled}
      isExpanded={expandedIds.has(criterion.id)}
      onExpandedChange={(isExpanded) =>
        setExpandedIds((current) =>
          isExpanded
            ? new Set(current).add(criterion.id)
            : withoutItem(current, criterion.id),
        )
      }
      isNew={newIds.has(criterion.id)}
      onNewComplete={(id) => setNewIds((current) => withoutItem(current, id))}
      onRemove={disabled ? undefined : setPendingRemoval}
      onBlur={(id) =>
        setErrors((current) =>
          new Map(current).set(id, getCriterionErrors(criterion)),
        )
      }
      onUpdateLabel={(id, label) =>
        onChange((current) => updateCriterionLabel(current, id, label))
      }
      onUpdateDescription={(id, description) =>
        onChange((current) =>
          updateCriterionDescription(current, id, description || undefined),
        )
      }
      onUpdateRequired={(id, required) =>
        onChange((current) => setCriterionRequired(current, id, required))
      }
      onChangeType={changeType}
      onUpdateMaxPoints={(id, maxPoints) =>
        onChange((current) => updateScoredMaxPoints(current, id, maxPoints))
      }
      onUpdateScoreLabel={(id, score, label) =>
        onChange((current) => updateScoreLabel(current, id, score, label))
      }
      onUpdateOptions={(id, options) =>
        onChange((current) => setSelectOptions(current, id, options))
      }
    />
  );

  return (
    <div className="flex flex-col gap-4">
      {criteria.length === 0 ? (
        <AdminEmptyState
          title={t('rubricEmptyTitle')}
          description={t('rubricEmptyDescription')}
        />
      ) : disabled ? (
        <div
          role="list"
          aria-label={tBuilder('rubricCriteriaHeading')}
          className="flex flex-col gap-3"
        >
          {criteria.map((criterion) => (
            <div key={criterion.id} role="listitem">
              {renderCard(criterion)}
            </div>
          ))}
        </div>
      ) : (
        <Sortable
          items={criteria}
          onChange={(items) =>
            onChange((current) =>
              ensureOverallRecommendationLast(
                reorderCriteria(
                  current,
                  items.map((item) => item.id),
                ),
              ),
            )
          }
          dragTrigger="handle"
          getItemLabel={(criterion) =>
            criterion.label || tShared('decisions.untitledLabel')
          }
          className="gap-3"
          renderDragPreview={([criterion]) =>
            criterion ? (
              <RubricCriterionDragPreview criterion={criterion} />
            ) : null
          }
          renderDropIndicator={RubricCriterionDropIndicator}
          aria-label={tBuilder('rubricCriteriaHeading')}
        >
          {(criterion, controls) => renderCard(criterion, controls)}
        </Sortable>
      )}
      {disabled ? null : (
        <Button variant="outline" className="w-full" onClick={add}>
          <LuPlus aria-hidden className="size-4" />
          {tBuilder('addCriterionAction')}
        </Button>
      )}
      <ConfirmDeleteModal
        isOpen={pendingRemoval !== null}
        title={tBuilder('deleteCriterionTitle')}
        message={tBuilder('deleteCriterionConfirm')}
        onConfirm={() => {
          if (pendingRemoval) {
            remove(pendingRemoval);
          }
        }}
        onCancel={() => setPendingRemoval(null)}
      />
    </div>
  );
}

function withoutItem(items: ReadonlySet<string>, item: string) {
  const next = new Set(items);
  next.delete(item);
  return next;
}

function withoutKey<Value>(entries: ReadonlyMap<string, Value>, key: string) {
  if (!entries.has(key)) {
    return entries;
  }
  const next = new Map(entries);
  next.delete(key);
  return next;
}
