'use client';

import type { XFormatPropertySchema } from '@op/common/client';
import { Accordion } from '@op/sense/Accordion';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@op/sense/DropdownMenu';
import { Sortable, type SortableItemControls } from '@op/sense/Sortable';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { IconType } from 'react-icons';
import {
  LuCircleCheck,
  LuGavel,
  LuListChecks,
  LuStar,
  LuType,
} from 'react-icons/lu';

import { type TranslationKey, useTranslations } from '@/lib/i18n';

import { RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH } from '../ProcessBuilder/stepContent/rubric/RubricCriterionCard';
import { CRITERION_TYPE_REGISTRY } from '../ProcessBuilder/stepContent/rubric/rubricCriterionRegistry';
import { FieldCardDropIndicator } from '../ProcessBuilder/stepContent/template/FieldCard';
import {
  OVERALL_RECOMMENDATION_KEY,
  type CriterionView,
  type RubricCriterionType,
  type FormJsonSchema,
  type RubricUpdate,
  addCriterion,
  changeCriterionType,
  disableOverallRecommendation,
  enableOverallRecommendation,
  ensureOverallRecommendationLast,
  getAllCriteria,
  getCriteria,
  getCriterion,
  getCriterionErrors,
  getCriterionType,
  getCriterionTypeSettings,
  removeCriterion,
  reorderCriteria,
  setCriterionRequired,
  updateCriterionDescription,
  updateCriterionJsonSchema,
  updateCriterionLabel,
} from '../reviewFormSchema';
import { AdminAddFieldMenu } from './AdminAddFieldMenu';
import { AdminEmptyState } from './AdminEmptyState';
import { AdminFieldBasics } from './AdminFieldBasics';
import {
  AdminFieldCard,
  AdminFieldDragPreview,
  AdminLockedField,
} from './AdminFieldCard';
import { AdminSettingSwitch } from './AdminFieldSettings';
import { PhaseRubricReuseDialog } from './PhaseRubricReuseDialog';
import { RubricTypeSettings } from './RubricTypeSettings';

type TypeSettings = Partial<
  Record<RubricCriterionType, Partial<XFormatPropertySchema>>
>;

/** The types an admin can pick, in the order the menu offers them. */
const RUBRIC_TYPES = [
  'scored',
  'yes_no',
  'single_select',
  'long_text',
] as const satisfies RubricCriterionType[];

type RubricFieldType = (typeof RUBRIC_TYPES)[number];

const RUBRIC_TYPE_DETAILS: Record<
  RubricFieldType,
  {
    labelKey: TranslationKey;
    namePlaceholderKey: TranslationKey;
    icon: IconType;
  }
> = {
  scored: {
    labelKey: 'decisions.processAdmin.rubricTypeScored',
    namePlaceholderKey: 'decisions.processAdmin.rubricNamePlaceholderScored',
    icon: LuStar,
  },
  yes_no: {
    labelKey: 'decisions.processAdmin.rubricTypeYesNo',
    namePlaceholderKey: 'decisions.processAdmin.rubricNamePlaceholderYesNo',
    icon: LuCircleCheck,
  },
  single_select: {
    labelKey: 'decisions.processAdmin.rubricTypeSingleSelect',
    namePlaceholderKey:
      'decisions.processAdmin.rubricNamePlaceholderSingleSelect',
    icon: LuListChecks,
  },
  long_text: {
    labelKey: 'decisions.processAdmin.rubricTypeLongText',
    namePlaceholderKey: 'decisions.processAdmin.rubricNamePlaceholderLongText',
    icon: LuType,
  },
};

/** The review form of a phase: the fields a reviewer answers, in order. */
export function PhaseRubricEditor({
  processInstanceId,
  rubric,
  savedRubric,
  disabled,
  saveAttempt,
  onChange,
}: {
  processInstanceId: string;
  rubric: FormJsonSchema;
  savedRubric: FormJsonSchema;
  disabled: boolean;
  saveAttempt: number;
  onChange: (update: RubricUpdate) => void;
}) {
  const t = useTranslations();
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [newId, setNewId] = useState<string | null>(null);
  const clearNewId = useCallback(() => setNewId(null), []);
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [seenSaveAttempt, setSeenSaveAttempt] = useState(0);
  // What a field had before its type changed this visit, so switching back restores it. The saved rubric covers earlier visits.
  const stashedSettings = useRef(new Map<string, TypeSettings>());
  const addRef = useRef<HTMLButtonElement>(null);
  // Set on delete and taken after the render, which may swap the list's button for the empty state's.
  const [shouldFocusAdd, setShouldFocusAdd] = useState(false);
  const criteria = getCriteria(rubric);
  const recommendation = getCriterion(rubric, OVERALL_RECOMMENDATION_KEY);
  if (seenSaveAttempt !== saveAttempt) {
    const all = getAllCriteria(rubric);
    setSeenSaveAttempt(saveAttempt);
    setCheckedIds(new Set(all.map((criterion) => criterion.id)));
    setOpenIds((current) => [
      ...new Set([
        ...current,
        ...all
          .filter((criterion) => getCriterionErrors(criterion).length > 0)
          .map((criterion) => criterion.id),
      ]),
    ]);
  }
  const untitled = t('decisions.processBuilder.untitledField');
  const choiceLabels = [t('Yes'), t('Maybe'), t('No')];
  const getTypeLabel = (type: RubricCriterionType) =>
    t(
      isRubricFieldType(type)
        ? RUBRIC_TYPE_DETAILS[type].labelKey
        : CRITERION_TYPE_REGISTRY[type].labelKey,
    );
  const getNamePlaceholder = (type: RubricCriterionType) =>
    isRubricFieldType(type)
      ? t(RUBRIC_TYPE_DETAILS[type].namePlaceholderKey)
      : undefined;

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

  const addRecommendation = () => {
    onChange((current) =>
      enableOverallRecommendation(
        current,
        t('decisions.processBuilder.overallRecommendationLabel'),
      ),
    );
    setOpenIds([OVERALL_RECOMMENDATION_KEY]);
    setNewId(OVERALL_RECOMMENDATION_KEY);
  };

  const remove = (id: string) => {
    onChange((current) =>
      id === OVERALL_RECOMMENDATION_KEY
        ? disableOverallRecommendation(current)
        : removeCriterion(current, id),
    );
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
    const settings = from && getCriterionTypeSettings(rubric, id, from);
    const stash = stashedSettings.current.get(id) ?? {};
    if (from && settings) {
      stash[from] = settings;
      stashedSettings.current.set(id, stash);
    }
    const stashed =
      stash[type] ?? getCriterionTypeSettings(savedRubric, id, type);
    onChange((current) => {
      const next = changeCriterionType(current, id, type, choiceLabels);
      return stashed ? updateCriterionJsonSchema(next, id, stashed) : next;
    });
  };

  const addMenu = (isPrimary: boolean) => (
    <AdminAddFieldMenu
      ref={addRef}
      label={t('decisions.processAdmin.rubricAddField')}
      options={RUBRIC_TYPES.map((type) => ({
        id: type,
        icon: RUBRIC_TYPE_DETAILS[type].icon,
        label: t(RUBRIC_TYPE_DETAILS[type].labelKey),
        onSelect: () => add(type),
      }))}
      isPrimary={isPrimary}
    >
      {recommendation ? null : (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={addRecommendation}>
            <LuGavel aria-hidden />
            {t('decisions.processAdmin.rubricTypeRecommendation')}
          </DropdownMenuItem>
        </>
      )}
    </AdminAddFieldMenu>
  );

  if (criteria.length === 0 && !recommendation) {
    return (
      <AdminEmptyState
        title={t('decisions.processAdmin.rubricEmptyTitle')}
        titleClassName="font-sans text-base font-strong"
        description={t(
          disabled
            ? 'decisions.processAdmin.rubricEmptyLockedDescription'
            : 'decisions.processAdmin.rubricEmptyDescription',
        )}
        action={
          disabled ? null : (
            <>
              {addMenu(true)}
              <PhaseRubricReuseDialog
                processInstanceId={processInstanceId}
                onChoose={(source) => {
                  onChange(() => ensureOverallRecommendationLast(source));
                  setShouldFocusAdd(true);
                }}
              />
            </>
          )
        }
      />
    );
  }

  if (disabled) {
    return (
      <div className="flex flex-col gap-3">
        {getAllCriteria(rubric).map((criterion) => (
          <AdminLockedField
            key={criterion.id}
            label={criterion.label || untitled}
            isRequired={criterion.required}
          />
        ))}
      </div>
    );
  }

  const renderItem = (
    criterion: CriterionView,
    controls?: SortableItemControls,
  ) => {
    const isRecommendation = criterion.id === OVERALL_RECOMMENDATION_KEY;
    const errors = checkedIds.has(criterion.id)
      ? getCriterionErrors(criterion)
      : undefined;
    const placement = controls
      ? { controls }
      : { pinnedLabel: t('decisions.processAdmin.rubricFieldPinned') };
    return (
      <AdminFieldCard
        id={criterion.id}
        label={criterion.label || untitled}
        isRequired={criterion.required}
        {...placement}
        errors={errors}
        isNew={criterion.id === newId}
        onNewComplete={clearNewId}
        settings={
          <AdminSettingSwitch
            label={t('decisions.processBuilder.requiredLabel')}
            checked={criterion.required}
            onCheckedChange={(isRequired) =>
              onChange((current) =>
                setCriterionRequired(current, criterion.id, isRequired),
              )
            }
          />
        }
        onDelete={() => remove(criterion.id)}
      >
        <AdminFieldBasics
          field={criterion}
          errors={errors}
          descriptionMaxLength={RUBRIC_CRITERION_DESCRIPTION_MAX_LENGTH}
          type={
            isRecommendation
              ? undefined
              : {
                  label: t('decisions.processAdmin.rubricScoredBy'),
                  value: criterion.criterionType,
                  options: RUBRIC_TYPES,
                  getOptionLabel: getTypeLabel,
                  onChange: (type) => changeType(criterion.id, type),
                }
          }
          namePlaceholder={
            isRecommendation
              ? undefined
              : getNamePlaceholder(criterion.criterionType)
          }
          onLabelChange={(label) =>
            onChange((current) =>
              ensureOverallRecommendationLast(
                updateCriterionLabel(current, criterion.id, label),
              ),
            )
          }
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
        {isRecommendation ? (
          <p className="text-muted-foreground">
            {t('decisions.processBuilder.overallRecommendationHint')}
          </p>
        ) : (
          <RubricTypeSettings
            criterion={criterion}
            errors={errors}
            savedRubric={savedRubric}
            onChange={onChange}
          />
        )}
      </AdminFieldCard>
    );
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
              <AdminFieldDragPreview label={criterion.label || untitled} />
            ) : null
          }
          renderDropIndicator={FieldCardDropIndicator}
          aria-label={t('decisions.processAdmin.rubricFieldsLabel')}
        >
          {renderItem}
        </Sortable>
        {recommendation ? renderItem(recommendation) : null}
      </Accordion>
      {addMenu(false)}
    </div>
  );
}

function isRubricFieldType(type: RubricCriterionType): type is RubricFieldType {
  return RUBRIC_TYPES.some((option) => option === type);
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
