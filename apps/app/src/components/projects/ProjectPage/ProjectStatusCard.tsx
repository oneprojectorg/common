import { formatDate } from '@/utils/formatting';
import { Card, CardContent } from '@op/sense/Card';
import { StatusDot, type StatusDotIntent } from '@op/sense/StatusDot';
import { toast } from '@op/sense/Toast';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';
import { LuCheck, LuClock } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectSideAction, ProjectSideSection } from './ProjectSideSection';

type ProjectStatusKind = 'not-started' | 'active' | 'done' | 'dropped';

type ProjectPhaseState = 'done' | 'current' | 'ahead';

interface ProjectPhase {
  id: string;
  label: string;
  state: ProjectPhaseState;
  /** When the project reached the phase. Not shown for a phase ahead. */
  reachedAt?: string;
}

interface ProjectStatus {
  label: string;
  kind: ProjectStatusKind;
  /** When the status was set. Omit when it is not known. */
  setAt?: string;
  /** Why the status was set. Omit for none. */
  reason?: string;
}

/**
 * The Status section of the project page. Static: no project has a status
 * yet, so the page passes the defaults of a new project.
 */
export const ProjectStatusCard = ({
  status,
  phases,
  nextUpdate,
  canSetCadence,
}: {
  status: ProjectStatus;
  phases: Array<ProjectPhase>;
  /** The next-update line, for example "No set cadence". Omit for none. */
  nextUpdate?: string;
  canSetCadence: boolean;
}) => {
  const t = useTranslations('projects.page');
  const tProjects = useTranslations('projects');
  const locale = useLocale();

  return (
    <ProjectSideSection
      title={t('statusHeading')}
      action={
        canSetCadence ? (
          <ProjectSideAction
            icon={<LuClock aria-hidden />}
            label={t('setCadenceAction')}
            onClick={() => toast(tProjects('notBuiltYet'))}
          />
        ) : null
      }
    >
      <Card size="sm">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <StatusDot
                intent={STATUS_INTENT[status.kind]}
                size="md"
                className="text-label"
              >
                <bdi>{status.label}</bdi>
              </StatusDot>
              {status.setAt ? (
                <span className="text-sm text-muted-foreground">
                  {formatDate(status.setAt, locale)}
                </span>
              ) : null}
            </div>
            {status.reason ? (
              <p
                dir="auto"
                className="text-sm text-muted-foreground ltr:text-left rtl:text-right"
              >
                {status.reason}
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
        </CardContent>
      </Card>
    </ProjectSideSection>
  );
};

const STATUS_INTENT: Record<ProjectStatusKind, StatusDotIntent> = {
  'not-started': 'neutral',
  active: 'warning',
  done: 'success',
  dropped: 'danger',
};

const ProjectPhaseStep = ({
  phase,
  locale,
}: {
  phase: ProjectPhase;
  locale: string;
}) => {
  const t = useTranslations('projects.page');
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
        <bdi>{phase.label}</bdi>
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
