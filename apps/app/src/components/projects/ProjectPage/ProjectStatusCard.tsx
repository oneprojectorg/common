import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import { LuCheck, LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import { useProjectDates } from '../projectDates';
import {
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
  type ProjectStatus,
} from '../projectStatus';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';

type ProjectPhaseState = 'done' | 'current' | 'ahead';

interface ProjectPhase {
  id: ProjectStatus;
  state: ProjectPhaseState;
  /** When the project reached the phase. Not shown for a phase ahead. */
  reachedAt?: string;
}

/**
 * The Status section of the project page. Static: no project has a status
 * yet, so the page passes the defaults of a new project.
 */
export const ProjectStatusCard = ({
  status,
  setAt,
  reason,
  phases,
  nextUpdate,
  canSetCadence,
}: {
  status: ProjectStatus;
  /** When the status was set. Omit when it is not known. */
  setAt?: string;
  /** Why the status was set. Omit for none. */
  reason?: string;
  phases: Array<ProjectPhase>;
  /** The next-update line, for example "No set cadence". Omit for none. */
  nextUpdate?: string;
  canSetCadence: boolean;
}) => {
  const t = useTranslations('projects.page');
  const tProjects = useTranslations('projects');
  const { formatRelativeDate } = useProjectDates();
  const showNotBuiltYet = useNotBuiltYet();

  return (
    <ProjectSideSection
      title={t('statusHeading')}
      action={
        canSetCadence ? (
          <ProjectSideAction
            icon={<LuClock aria-hidden />}
            label={t('setCadenceAction')}
            onClick={() => showNotBuiltYet('page_set_cadence')}
          />
        ) : null
      }
    >
      <ProjectSideCard>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <StatusDot
              intent={PROJECT_STATUS_INTENTS[status]}
              size="md"
              className="text-base"
            >
              {tProjects(PROJECT_STATUS_LABEL_KEYS[status])}
            </StatusDot>
            {setAt ? (
              <span className="text-sm text-muted-foreground">
                {formatRelativeDate(setAt)}
              </span>
            ) : null}
          </div>
          {reason ? (
            <p
              dir="auto"
              className="text-sm text-muted-foreground ltr:text-left rtl:text-right"
            >
              {reason}
            </p>
          ) : null}
          <ol
            aria-label={t('phasesLabel')}
            className="flex flex-col border-t pt-4"
          >
            {phases.map((phase) => (
              <ProjectPhaseStep key={phase.id} phase={phase} />
            ))}
          </ol>
          {nextUpdate ? (
            <p className="flex items-center gap-2 text-base text-muted-foreground">
              <LuClock aria-hidden className="size-4" />
              {nextUpdate}
            </p>
          ) : null}
        </div>
      </ProjectSideCard>
    </ProjectSideSection>
  );
};

const ProjectPhaseStep = ({ phase }: { phase: ProjectPhase }) => {
  const t = useTranslations('projects.page');
  const tProjects = useTranslations('projects');
  const { formatDate } = useProjectDates();
  const isCurrent = phase.state === 'current';

  return (
    <li
      aria-current={isCurrent ? 'step' : undefined}
      className="flex min-h-9 items-center gap-3 text-base"
    >
      <ProjectPhaseMark state={phase.state} />
      <span
        className={cn(
          'min-w-0 flex-1',
          phase.state === 'ahead' ? 'text-muted-foreground' : 'text-foreground',
          isCurrent && 'font-strong',
        )}
      >
        {tProjects(PROJECT_STATUS_LABEL_KEYS[phase.id])}
        {isCurrent ? (
          <span className="font-normal text-muted-foreground">
            {' · '}
            {t('phaseNow')}
          </span>
        ) : null}
        {phase.state === 'done' ? (
          <span className="sr-only">{t('phaseDone')}</span>
        ) : null}
      </span>
      {phase.reachedAt && phase.state !== 'ahead' ? (
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {formatDate(phase.reachedAt)}
        </span>
      ) : null}
    </li>
  );
};

const ProjectPhaseMark = ({ state }: { state: ProjectPhaseState }) => {
  if (state === 'done') {
    return (
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
      >
        <LuCheck className="size-3" strokeWidth={3} />
      </span>
    );
  }

  if (state === 'current') {
    return (
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-primary"
      >
        <span className="size-2.5 rounded-full bg-primary" />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className="size-5 shrink-0 rounded-full border-2 border-input"
    />
  );
};
