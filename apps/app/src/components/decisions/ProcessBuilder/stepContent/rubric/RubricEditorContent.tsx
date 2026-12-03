'use client';

import { trpc } from '@op/api/client';
import type { RubricTemplateSchema } from '@op/common/client';
import { Header1 } from '@op/sense/Header';
import { Switch } from '@op/sense/Switch';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import { useProcessBuilderAutosave } from '@/components/decisions/ProcessBuilder/ProcessBuilderAutosaveContext';
import { SaveStatusIndicator } from '@/components/decisions/ProcessBuilder/components/SaveStatusIndicator';
import type { SectionProps } from '@/components/decisions/ProcessBuilder/contentRegistry';
import { useProcessBuilderStore } from '@/components/decisions/ProcessBuilder/stores/useProcessBuilderStore';
import {
  createEmptyRubricTemplate,
  disableOverallRecommendation,
  enableOverallRecommendation,
  hasOverallRecommendation,
} from '@/components/decisions/rubricTemplate';
import { ToggleRow } from '@/components/layout/split/form/ToggleRow';

import { RubricCriteriaEditor } from './RubricCriteriaEditor';

export function RubricEditorContent({
  instanceId,
  decisionProfileId,
}: SectionProps) {
  const t = useTranslations();

  const storeRubricTemplate = useProcessBuilderStore(
    (s) => s.instances[decisionProfileId]?.rubricTemplate,
  );

  // Load instance data from the backend
  const [instance] = trpc.decision.getInstance.useSuspenseQuery({ instanceId });
  const instanceData = instance.instanceData;

  const initialTemplate = useMemo(() => {
    const saved = storeRubricTemplate ?? instanceData?.rubricTemplate;
    if (saved && Object.keys(saved.properties ?? {}).length > 0) {
      return saved;
    }
    return createEmptyRubricTemplate();
  }, [storeRubricTemplate, instanceData?.rubricTemplate]);

  const [template, setTemplate] =
    useState<RubricTemplateSchema>(initialTemplate);
  const isInitialLoadRef = useRef(true);

  const { saveChanges, autosaveStatus } = useProcessBuilderAutosave();

  // Save rubric changes via the shared autosave context (skip initial load)
  useEffect(() => {
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      return;
    }
    saveChanges({ rubricTemplate: template });
  }, [template]);

  const overallRecommendationEnabled = hasOverallRecommendation(template);

  const handleOverallRecommendationToggle = useCallback((enabled: boolean) => {
    setTemplate((prev) =>
      enabled
        ? enableOverallRecommendation(prev)
        : disableOverallRecommendation(prev),
    );
  }, []);

  return (
    <div className="flex h-full flex-col">
      <main className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto w-full max-w-160 space-y-6 p-4 pb-24 md:p-8 md:pb-8">
          <div className="mb-10 flex items-center justify-between gap-4">
            <Header1 className="text-headline">
              {t('decisions.processBuilder.reviewRubricSectionLabel')}
            </Header1>
            <div className="flex items-center gap-3">
              <SaveStatusIndicator
                status={autosaveStatus.status}
                savedAt={autosaveStatus.savedAt}
              />
            </div>
          </div>

          <ToggleRow
            label={t('decisions.processBuilder.overallRecommendationLabel')}
            description={t(
              'decisions.processBuilder.overallRecommendationHint',
            )}
            className="p-0"
          >
            <Switch
              checked={overallRecommendationEnabled}
              onCheckedChange={handleOverallRecommendationToggle}
            />
          </ToggleRow>

          <hr className="border-border" />
          <RubricCriteriaEditor rubric={template} onChange={setTemplate} />
        </div>
      </main>
    </div>
  );
}
