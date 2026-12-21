import type { ProjectWithAccess } from '@op/api/encoders';
import type { ProjectPhaseStatus, ProjectStatus } from '@op/common/client';
import { StatusDot } from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import { LuCheck, LuClock, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectStatusText } from '../ProjectStatusText';
import { useNotBuiltYet } from '../notBuiltYet';
import { useProjectDates } from '../projectDates';
import {
  getProjectStatusIntent,
  useProjectStatusLabel,
} from '../projectStatus';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideSection,
} from './ProjectSideSection';

type ProjectPhaseState = 'done' | 'current' | 'hold' | 'stopped' | 'ahead';

/** A connector between two steps: drawn in the primary colour up to the reached phase. */
type ProjectTrackLine = 'reached' | 'ahead' | 'none';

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
 * The Status section of the project page: the status, when it was set, the
 * first sentence of the update that set it, and the track of phases. An
 * archived project shows Archived, its reason, and a
 * track that stops on the phase it was in. A project on hold shows its phase
 * on hold, from the date of the hold. Cadence is not built yet.
 */
export const ProjectStatusCard = ({
  phases: projectPhases,
  phase,
  previousPhase,
  phaseUpdatedAt,
  onHold,
  statusUpdatedAt,
  archive,
  statusReason,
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
  /** Whether the project is on hold in its phase. */
  onHold: boolean;
  /** When the status or the hold was set. Null while the project has the default status. */
  statusUpdatedAt: string | null;
  /** Null while the project is not archived. */
  archive: ProjectWithAccess['archive'];
  /** The first sentence of the update that set the status. Null for none. */
  statusReason: string | null;
  /** When the project was created. Omit when it is not known. */
  createdAt?: string;
  /** The next-update line, for example "No set cadence". Omit for none. */
  nextUpdate?: string;
  canSetCadence: boolean;
}) => {
  const t = useTranslations('projects.page');
  const { formatRelativeDate } = useProjectDates();
  const showNotBuiltYet = useNotBuiltYet();
  const status: ProjectStatus = archive
    ? { id: 'archived', label: null, kind: 'archived' }
    : phase;
  const isOnHold = onHold && !archive;
  const reason = archive ? archive.note : statusReason;
  const setAt =
    archive?.archivedAt ??
    (isOnHold ? statusUpdatedAt : phaseUpdatedAt) ??
    createdAt;
  const trackPhases = getTrackPhases({
    phases: projectPhases,
    phase,
    previousPhase,
    phaseUpdatedAt,
    isArchived: archive !== null,
    isOnHold,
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
          <div
            aria-live="polite"
            className="flex items-center justify-between gap-2"
          >
            <StatusDot
              intent={getProjectStatusIntent({ status, onHold: isOnHold })}
              className="text-base"
            >
              <ProjectStatusText status={status} onHold={isOnHold} />
            </StatusDot>
            {setAt ? (
              <span className="text-sm text-muted-foreground">
                {formatRelativeDate(setAt)}
              </span>
            ) : null}
          </div>
          {reason ? (
            <p className="text-base text-muted-foreground">
              <bdi>{reason}</bdi>
            </p>
          ) : null}
          <ol
            aria-label={t('phasesLabel')}
            className="flex flex-col border-t pt-4"
          >
            {trackPhases.map((trackPhase, index) => (
              <ProjectPhaseStep
                key={trackPhase.phase.id}
                trackPhase={trackPhase}
                lineBefore={
                  index === 0 ? 'none' : getLineState(trackPhase.state)
                }
                lineAfter={
                  index === trackPhases.length - 1
                    ? 'none'
                    : getLineState(trackPhases[index + 1]?.state)
                }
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
  lineBefore,
  lineAfter,
}: {
  trackPhase: ProjectTrackPhase;
  /** The connector from the step above. */
  lineBefore: ProjectTrackLine;
  /** The connector to the step below. */
  lineAfter: ProjectTrackLine;
}) => {
  const t = useTranslations('projects.page');
  const getStatusLabel = useProjectStatusLabel();
  const { formatDate } = useProjectDates();
  const isCurrent = trackPhase.state === 'current';
  const isOnHold = trackPhase.state === 'hold';
  const isStopped = trackPhase.state === 'stopped';
  const isReached = isCurrent || isOnHold || isStopped;

  return (
    <li
      aria-current={isReached ? 'step' : undefined}
      className="flex min-h-9 items-center gap-3 text-base"
    >
      <span aria-hidden className="flex flex-col items-center self-stretch">
        <ProjectTrackConnector line={lineBefore} />
        <ProjectPhaseMark state={trackPhase.state} />
        <ProjectTrackConnector line={lineAfter} />
      </span>
      <span
        className={cn(
          'min-w-0 flex-1',
          trackPhase.state === 'ahead'
            ? 'text-muted-foreground'
            : 'text-foreground',
          isReached && 'font-strong',
        )}
      >
        <bdi>{getStatusLabel(trackPhase.phase)}</bdi>
        {isReached ? (
          <span className="font-normal text-muted-foreground">
            {' · '}
            {t(
              getPhaseNoteKey({
                state: trackPhase.state,
                stopReason: trackPhase.stopReason,
              }),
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

const ProjectTrackConnector = ({ line }: { line: ProjectTrackLine }) => (
  <span
    className={cn(
      'min-h-2 w-px flex-1',
      line === 'reached' && 'bg-primary',
      line === 'ahead' && 'bg-border',
    )}
  />
);

const getLineState = (state?: ProjectPhaseState): ProjectTrackLine =>
  state === 'ahead' ? 'ahead' : 'reached';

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

  if (state === 'hold') {
    return (
      <span
        aria-hidden
        className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-warning"
      >
        <span className="size-2.5 rounded-full bg-warning" />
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
  state,
  stopReason,
}: {
  state: ProjectPhaseState;
  stopReason?: ProjectStopReason;
}) => {
  if (state === 'current') {
    return 'phaseNow';
  }

  if (state === 'hold') {
    return 'phaseOnHold';
  }

  return stopReason === 'archived' ? 'phaseArchivedHere' : 'phaseDroppedHere';
};

/**
 * The phases on the track: every phase that is not a dropped phase. A dropped
 * project stops on the phase it was in before the drop; an archived one
 * stops on its phase, or where it was dropped. A project on hold holds on its
 * phase. A complete phase is done. The first phase is reached when the
 * project is created.
 */
const getTrackPhases = ({
  phases,
  phase,
  previousPhase,
  phaseUpdatedAt,
  isArchived,
  isOnHold,
  createdAt,
}: {
  phases: ProjectPhaseStatus[];
  phase: ProjectStatus;
  previousPhase: ProjectStatus | null;
  phaseUpdatedAt: string | null;
  isArchived: boolean;
  isOnHold: boolean;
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
      state = getReachedState({
        isStopped,
        isOnHold,
        isReachedPhaseComplete,
      });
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
  isOnHold,
  isReachedPhaseComplete,
}: {
  isStopped: boolean;
  isOnHold: boolean;
  isReachedPhaseComplete: boolean;
}): ProjectPhaseState => {
  if (isStopped) {
    return 'stopped';
  }

  if (isOnHold) {
    return 'hold';
  }

  return isReachedPhaseComplete ? 'done' : 'current';
};
