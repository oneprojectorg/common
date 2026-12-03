'use client';

import type { XFormatPropertySchema } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Sortable, type SortableItemControls } from '@op/sense/Sortable';
import { type ReactNode, useRef, useState } from 'react';
import { LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n/routing';

import { ConfirmDeleteModal } from '@/components/ConfirmDeleteModal';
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
  setSelectOptions,
  updateCriterionDescription,
  updateCriterionJsonSchema,
  updateCriterionLabel,
  updateScoreLabel,
  updateScoredMaxPoints,
} from '@/components/decisions/rubricTemplate';

import {
  RubricCriterionCard,
  RubricCriterionDragPreview,
  RubricCriterionDropIndicator,
} from './RubricCriterionCard';

/** Add, edit, reorder and remove a rubric's criteria; the overall recommendation is left to the caller. */
export function RubricCriteriaEditor({
  rubric,
  disabled = false,
  emptyState,
  onChange,
}: {
  rubric: RubricTemplateSchema;
  disabled?: boolean;
  emptyState?: ReactNode;
  onChange: (update: RubricUpdate) => void;
}) {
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
  const stashedSettings = useRef(
    new Map<
      string,
      Partial<Record<RubricCriterionType, Partial<XFormatPropertySchema>>>
    >(),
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
    stashedSettings.current.delete(id);
    setPendingRemoval(null);
  };

  const changeType = (id: string, type: RubricCriterionType) => {
    const from = getCriterionType(rubric, id);
    const schema = getCriterionSchema(rubric, id);
    const stash = stashedSettings.current.get(id) ?? {};
    if (schema && (from === 'scored' || from === 'single_select')) {
      stash[from] = { maximum: schema.maximum, oneOf: schema.oneOf };
      stashedSettings.current.set(id, stash);
    }
    const stashed = stash[type];
    onChange((current) => {
      const next = changeCriterionType(current, id, type, [
        tShared('Yes'),
        tShared('Maybe'),
        tShared('No'),
      ]);
      return stashed ? updateCriterionJsonSchema(next, id, stashed) : next;
    });
  };

  const renderCard = (
    criterion: CriterionView,
    controls?: SortableItemControls,
  ) => {
    const liveErrors = getCriterionErrors(criterion);
    return (
      <RubricCriterionCard
        criterion={criterion}
        errors={(errors.get(criterion.id) ?? []).filter((error) =>
          liveErrors.includes(error),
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
          setErrors((current) => new Map(current).set(id, liveErrors))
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
  };

  return (
    <div className="flex flex-col gap-4">
      {criteria.length === 0 ? (
        emptyState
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
