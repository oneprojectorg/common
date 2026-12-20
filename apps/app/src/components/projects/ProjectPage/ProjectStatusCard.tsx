import type { ProjectWithAccess } from '@op/api/encoders';
import type { ProjectPhaseStatus, ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import { LuCheck, LuClock, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import { useProjectDates } from '../projectDates';
import {
  PROJECT_STATUS_INTENTS,
  useProjectStatusLabel,
} from '../projectStatus';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';

type ProjectPhaseState = 'done' | 'current' | 'stopped' | 'ahead';

/** Why the track stopped on a phase. */
type ProjectStopReason = 'dropped' | 'archived';

interface ProjectTrackPhase {
  phase: ProjectPhaseStatus;
  state: ProjectPhaseState;
  /** Set on the phase the track stopped on. */
  stopReason?: ProjectStopReason;
  /** When the project reached the phase. Not shown for a phase ahead. */
  reachedAt?: string;
}

/**
 * The Status section of the project page: the status, when it was set, and
 * the track of phases. An archived project shows Archived, its reason, and a
 * track that stops on the phase it was in. Cadence is not built yet.
 */
export const ProjectStatusCard = ({
  phases: projectPhases,
  phase,
  previousPhase,
  phaseUpdatedAt,
  archive,
  createdAt,
  nextUpdate,
  canSetCadence,
}: {
  /** The phases the project moves through, in order. */
  phases: ProjectPhaseStatus[];
  /** The latest status that is not archived. */
  phase: ProjectStatus;
  /** The phase before the current one. Null when it had none. */
  previousPhase: ProjectStatus | null;
  /** When the phase was set. Null while the project has the default status. */
  phaseUpdatedAt: string | null;
  /** Null while the project is not archived. */
  archive: ProjectWithAccess['archive'];
  /** When the project was created. Omit when it is not known. */
  createdAt?: string;
  /** The next-update line, for example "No set cadence". Omit for none. */
  nextUpdate?: string;
  canSetCadence: boolean;
}) => {
  const t = useTranslations('projects.page');
  const getStatusLabel = useProjectStatusLabel();
  const { formatRelativeDate } = useProjectDates();
  const showNotBuiltYet = useNotBuiltYet();
  const status: ProjectStatus = archive
    ? { id: 'archived', label: null, kind: 'archived' }
    : phase;
  const setAt = archive?.archivedAt ?? phaseUpdatedAt ?? createdAt;
  const trackPhases = getTrackPhases({
    phases: projectPhases,
    phase,
    previousPhase,
    phaseUpdatedAt,
    isArchived: archive !== null,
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
              intent={PROJECT_STATUS_INTENTS[status.kind]}
              size="md"
              className="text-base"
            >
              <bdi>{getStatusLabel(status)}</bdi>
            </StatusDot>
            {setAt ? (
              <span className="text-sm text-muted-foreground">
                {formatRelativeDate(setAt)}
              </span>
            ) : null}
          </div>
          {archive?.note ? (
            <p className="text-base text-muted-foreground">
              <bdi>{archive.note}</bdi>
            </p>
          ) : null}
          <ol
            aria-label={t('phasesLabel')}
            className="flex flex-col border-t pt-4"
          >
            {trackPhases.map((trackPhase) => (
              <ProjectPhaseStep
                key={trackPhase.phase.id}
                trackPhase={trackPhase}
              />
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

const ProjectPhaseStep = ({
  trackPhase,
}: {
  trackPhase: ProjectTrackPhase;
}) => {
  const t = useTranslations('projects.page');
  const getStatusLabel = useProjectStatusLabel();
  const { formatDate } = useProjectDates();
  const isCurrent = trackPhase.state === 'current';
  const isStopped = trackPhase.state === 'stopped';

  return (
    <li
      aria-current={isCurrent || isStopped ? 'step' : undefined}
      className="flex min-h-9 items-center gap-3 text-base"
    >
      <ProjectPhaseMark state={trackPhase.state} />
      <span
        className={cn(
          'min-w-0 flex-1',
          trackPhase.state === 'ahead'
            ? 'text-muted-foreground'
            : 'text-foreground',
          (isCurrent || isStopped) && 'font-strong',
        )}
      >
        <bdi>{getStatusLabel(trackPhase.phase)}</bdi>
        {isCurrent || isStopped ? (
          <span className="font-normal text-muted-foreground">
            {' · '}
            {t(
              getPhaseNoteKey({ isCurrent, stopReason: trackPhase.stopReason }),
            )}
          </span>
        ) : null}
        {trackPhase.state === 'done' ? (
          <span className="sr-only">{t('phaseDone')}</span>
        ) : null}
      </span>
      {trackPhase.reachedAt && trackPhase.state !== 'ahead' ? (
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {formatDate(trackPhase.reachedAt)}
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

const getPhaseNoteKey = ({
  isCurrent,
  stopReason,
}: {
  isCurrent: boolean;
  stopReason?: ProjectStopReason;
}) => {
  if (isCurrent) {
    return 'phaseNow';
  }

  return stopReason === 'archived' ? 'phaseArchivedHere' : 'phaseDroppedHere';
};

/**
 * The phases on the track: every phase that is not a dropped phase. A dropped
 * project stops on the phase it was in before the drop; an archived one
 * stops on its phase, or where it was dropped. A complete phase is done. The
 * first phase is reached when the project is created.
 */
const getTrackPhases = ({
  phases,
  phase,
  previousPhase,
  phaseUpdatedAt,
  isArchived,
  createdAt,
}: {
  phases: ProjectPhaseStatus[];
  phase: ProjectStatus;
  previousPhase: ProjectStatus | null;
  phaseUpdatedAt: string | null;
  isArchived: boolean;
  createdAt?: string;
}): ProjectTrackPhase[] => {
  const trackPhases = phases.filter(({ kind }) => kind !== 'dropped');
  const isDropped = phase.kind === 'dropped';
  const isStopped = isDropped || isArchived;
  const stopPhaseId = isDropped ? previousPhase?.id : phase.id;
  const stopIndex = trackPhases.findIndex(({ id }) => id === stopPhaseId);
  // A project dropped before it had another status stops on the first phase.
  const reachedIndex = Math.max(stopIndex, 0);
  const isReachedPhaseComplete = trackPhases[reachedIndex]?.kind === 'complete';
  const stopReason: ProjectStopReason = isArchived ? 'archived' : 'dropped';

  return trackPhases.map((trackPhase, index) => {
    let state: ProjectPhaseState = 'ahead';
    if (index < reachedIndex) {
      state = 'done';
    } else if (index === reachedIndex) {
      state = getReachedState({ isStopped, isReachedPhaseComplete });
    }

    let reachedAt = index === 0 ? createdAt : undefined;
    if (index === reachedIndex && !isDropped && phaseUpdatedAt) {
      reachedAt = phaseUpdatedAt;
    }

    return {
      phase: trackPhase,
      state,
      reachedAt,
      stopReason: state === 'stopped' ? stopReason : undefined,
    };
  });
};

const getReachedState = ({
  isStopped,
  isReachedPhaseComplete,
}: {
  isStopped: boolean;
  isReachedPhaseComplete: boolean;
}): ProjectPhaseState => {
  if (isStopped) {
    return 'stopped';
  }

  return isReachedPhaseComplete ? 'done' : 'current';
};
