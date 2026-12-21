'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import { StatusDot } from '@op/sense/StatusDot';
import { Suspense, useRef, useState } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  PROJECT_STATUS_INTENTS,
  useProjectStatusLabel,
} from '../projectStatus';
import { ProjectPhasesDialog } from './ProjectPhasesDialog';

interface ProjectPhasesGroupProps {
  processInstanceId: string;
  processName: string;
}

const PHASES_GROUP_ID = 'project-group-phases';

/**
 * The Phases group of the wizard from a proposal: the process's phases, and
 * Change, which opens the phases editor. It shows only while the process has
 * no project, so the first project is where the phases get set.
 */
export const ProjectPhasesGroup = (props: ProjectPhasesGroupProps) => (
  // The group is a shortcut to the Projects tab, so a failed read hides it.
  <APIErrorBoundary fallbacks={{ default: () => null }}>
    <Suspense fallback={null}>
      <ProjectPhasesGroupContent {...props} />
    </Suspense>
  </APIErrorBoundary>
);

const ProjectPhasesGroupContent = ({
  processInstanceId,
  processName,
}: ProjectPhasesGroupProps) => {
  const t = useTranslations('projects.phases');
  const getStatusLabel = useProjectStatusLabel();
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const changeButton = useRef<HTMLButtonElement>(null);
  const [[{ phases }, firstProjects]] = trpc.useSuspenseQueries((queries) => [
    queries.projects.getPhases({ processInstanceId }),
    queries.projects.list({
      limit: 1,
      processInstanceIds: [processInstanceId],
    }),
  ]);

  if (firstProjects.items.length > 0) {
    return null;
  }

  return (
    <section aria-labelledby={PHASES_GROUP_ID} className="flex flex-col gap-2">
      <Header2 id={PHASES_GROUP_ID} className="font-sans text-base font-strong">
        {t('wizardHeading')}
      </Header2>
      <p className="-mt-1 text-sm text-muted-foreground">
        {t.rich('wizardDescription', {
          process: processName,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        })}
      </p>
      <div className="flex items-center justify-between gap-4 rounded-lg border bg-background px-4 py-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {phases.map((phase) => (
            <li key={phase.id} className="whitespace-nowrap">
              <StatusDot intent={PROJECT_STATUS_INTENTS[phase.kind]}>
                <bdi>{getStatusLabel(phase)}</bdi>
              </StatusDot>
            </li>
          ))}
        </ul>
        <Button
          ref={changeButton}
          type="button"
          variant="ghost"
          size="sm"
          className="-me-2 shrink-0 text-primary"
          onClick={() => setIsEditorOpen(true)}
        >
          {t('changeAction')}
        </Button>
      </div>
      <ProjectPhasesDialog
        processInstanceId={processInstanceId}
        processName={processName}
        phases={phases}
        isOpen={isEditorOpen}
        onOpenChange={setIsEditorOpen}
        finalFocus={changeButton}
      />
    </section>
  );
};
