import type { ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import { LuCheck, LuClock, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import { useProjectDates } from '../projectDates';
import {
  PROJECT_PHASES,
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
} from '../projectStatus';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';

type ProjectPhaseState = 'done' | 'current' | 'stopped' | 'ahead';

interface ProjectPhase {
  id: (typeof PROJECT_PHASES)[number];
  state: ProjectPhaseState;
  /** When the project reached the phase. Not shown for a phase ahead. */
  reachedAt?: string;
}

/**
 * The Status section of the project page: the status, when it was set, and
 * the track of phases. Cadence is not built yet.
 */
export const ProjectStatusCard = ({
  status,
  previousStatus,
  statusUpdatedAt,
  createdAt,
  nextUpdate,
  canSetCadence,
}: {
  status: ProjectStatus;
  /** The status before the current one. Null when it had none. */
  previousStatus: ProjectStatus | null;
  /** When the status was set. Null while the project has the default status. */
  statusUpdatedAt: string | null;
  /** When the project was created. Omit when it is not known. */
  createdAt?: string;
  /** The next-update line, for example "No set cadence". Omit for none. */
  nextUpdate?: string;
  canSetCadence: boolean;
}) => {
  const t = useTranslations('projects.page');
  const tProjects = useTranslations('projects');
  const { formatRelativeDate } = useProjectDates();
  const showNotBuiltYet = useNotBuiltYet();
  const setAt = statusUpdatedAt ?? createdAt;
  const phases = getProjectPhases({
    status,
    previousStatus,
    statusUpdatedAt,
    createdAt,
  });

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
  const isStopped = phase.state === 'stopped';

  return (
    <li
      aria-current={isCurrent || isStopped ? 'step' : undefined}
      className="flex min-h-9 items-center gap-3 text-base"
    >
      <ProjectPhaseMark state={phase.state} />
      <span
        className={cn(
          'min-w-0 flex-1',
          phase.state === 'ahead' ? 'text-muted-foreground' : 'text-foreground',
          (isCurrent || isStopped) && 'font-strong',
        )}
      >
        {tProjects(PROJECT_STATUS_LABEL_KEYS[phase.id])}
        {isCurrent || isStopped ? (
          <span className="font-normal text-muted-foreground">
            {' · '}
            {isCurrent ? t('phaseNow') : t('phaseDroppedHere')}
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

  if (state === 'stopped') {
    return (
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-muted-foreground text-muted-foreground"
      >
        <LuX className="size-3" strokeWidth={3} />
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

/**
 * The phases on the track. A dropped project stops on the phase it was in
 * before the drop. The first phase is reached when the project is created.
 */
const getProjectPhases = ({
  status,
  previousStatus,
  statusUpdatedAt,
  createdAt,
}: {
  status: ProjectStatus;
  previousStatus: ProjectStatus | null;
  statusUpdatedAt: string | null;
  createdAt?: string;
}): ProjectPhase[] => {
  const isDropped = status === 'dropped';
  const stopIndex = PROJECT_PHASES.findIndex(
    (phase) => phase === (isDropped ? previousStatus : status),
  );
  // A project dropped before it had another status stops on the first phase.
  const reachedIndex = Math.max(stopIndex, 0);

  return PROJECT_PHASES.map((id, index) => {
    let state: ProjectPhaseState = 'ahead';
    if (index < reachedIndex) {
      state = 'done';
    } else if (index === reachedIndex) {
      state = isDropped ? 'stopped' : 'current';
    }

    let reachedAt = index === 0 ? createdAt : undefined;
    if (index === reachedIndex && !isDropped && statusUpdatedAt) {
      reachedAt = statusUpdatedAt;
    }

    return { id, state, reachedAt };
  });
};
