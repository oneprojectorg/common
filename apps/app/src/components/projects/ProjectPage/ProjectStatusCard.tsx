import { formatDate } from '@/utils/formatting';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import { LuCheck, LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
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
  const locale = useLocale();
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
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <StatusDot
              intent={PROJECT_STATUS_INTENTS[status]}
              size="md"
              className="text-label"
            >
              {tProjects(PROJECT_STATUS_LABEL_KEYS[status])}
            </StatusDot>
            {setAt ? (
              <span className="text-sm text-muted-foreground">
                {formatDate(setAt, locale)}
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
        </div>

        <ol aria-label={t('phasesLabel')} className="flex flex-col gap-2">
          {phases.map((phase) => (
            <ProjectPhaseStep key={phase.id} phase={phase} locale={locale} />
          ))}
        </ol>

        {nextUpdate ? (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <LuClock aria-hidden className="size-4" />
            {nextUpdate}
          </p>
        ) : null}
      </ProjectSideCard>
    </ProjectSideSection>
  );
};

const ProjectPhaseStep = ({
  phase,
  locale,
}: {
  phase: ProjectPhase;
  locale: string;
}) => {
  const t = useTranslations('projects.page');
  const tProjects = useTranslations('projects');
  const isCurrent = phase.state === 'current';

  return (
    <li
      aria-current={isCurrent ? 'step' : undefined}
      className="flex items-center gap-2 text-sm"
    >
      <ProjectPhaseMark state={phase.state} />
      <span
        className={cn(
          'min-w-0 flex-1',
          phase.state === 'ahead' ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {tProjects(PROJECT_STATUS_LABEL_KEYS[phase.id])}
        {isCurrent ? (
          <span className="text-muted-foreground">
            {' · '}
            {t('phaseNow')}
          </span>
        ) : null}
        {phase.state === 'done' ? (
          <span className="sr-only">{t('phaseDone')}</span>
        ) : null}
      </span>
      {phase.reachedAt && phase.state !== 'ahead' ? (
        <span className="text-xs text-muted-foreground">
          {formatDate(phase.reachedAt, locale)}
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
        className="flex size-4 shrink-0 items-center justify-center rounded-full bg-success-muted text-success"
      >
        <LuCheck className="size-3" />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        'size-4 shrink-0 rounded-full',
        state === 'current' ? 'bg-foreground' : 'border border-border',
      )}
    />
  );
};
