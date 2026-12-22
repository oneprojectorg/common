'use client';

import { isTRPCClientError, trpc } from '@op/api/client';
import {
  PROJECT_PHASE_COLORS,
  PROJECT_PHASE_LABEL_MAX_LENGTH,
  type ProjectPhaseColor,
  type ProjectPhaseKind,
  type ProjectPhaseStatus,
  getProjectPhaseKind,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import { Input } from '@op/sense/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { StatusDot } from '@op/sense/StatusDot';
import { toast } from '@op/sense/Toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@op/sense/Tooltip';
import { cn } from '@op/sense/lib/utils';
import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from 'react';
import { LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from '../ProjectPage/PendingIcon';
import {
  PROJECT_STATUS_LABEL_KEYS,
  getProjectStatusDot,
  useProjectStatusLabel,
} from '../projectStatus';
import {
  type ProjectPhaseDraft,
  type ProjectPhaseLock,
  addProjectPhase,
  canAddProjectPhase,
  createProjectPhase,
  getDefaultProjectPhases,
  getProjectPhaseLock,
  getUnnamedProjectPhase,
  isSameProjectPhases,
  toSavedProjectPhases,
} from './projectPhasesEditor';

interface ProjectPhasesDialogProps {
  processInstanceId: string;
  processName: string;
  /** The process's phases as they are saved. */
  phases: ProjectPhaseStatus[];
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Where focus goes when the dialog closes. Omit for the control that opened it. */
  finalFocus?: RefObject<HTMLButtonElement | null>;
}

/** Why the server refused the list. */
type ProjectPhasesConflict =
  | { reason: 'phase_in_use'; projectCount: number }
  | { reason: 'phase_kind_in_use'; projectCount: number; phaseId: string };

const COLOR_LABEL_KEYS = {
  red: 'redColorOption',
  orange: 'orangeColorOption',
  yellow: 'yellowColorOption',
  green: 'greenColorOption',
  teal: 'tealColorOption',
  blue: 'blueColorOption',
  purple: 'purpleColorOption',
  gray: 'grayColorOption',
} as const satisfies Record<ProjectPhaseColor, string>;

/** The value of the swatch that clears a phase's color. Never a color name. */
const DEFAULT_COLOR = 'default';

/**
 * The phases every project of a process moves through: add, rename, recolor
 * and remove. The first and the last phase stay, so a list always says where
 * a project starts and when it is done. The server refuses to remove a phase
 * that a project has or had.
 */
export const ProjectPhasesDialog = ({
  isOpen,
  onOpenChange,
  finalFocus,
  ...formProps
}: ProjectPhasesDialogProps) => {
  const t = useTranslations('projects.phases');
  const tRoot = useTranslations();

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        finalFocus={finalFocus}
        className="sm:max-w-180"
      >
        <DialogHeader>
          <DialogTitle>{t('dialogTitle')}</DialogTitle>
          <DialogDescription>
            {t.rich('dialogDescription', {
              process: formProps.processName,
              bdi: (chunks) => <bdi>{chunks}</bdi>,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogClose
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tRoot('Close')}
              className="fixed end-4 top-4 z-20 opacity-70 hover:bg-transparent hover:opacity-100 sm:absolute"
            />
          }
        >
          <LuX aria-hidden />
        </DialogClose>
        <ProjectPhasesForm {...formProps} onSaved={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
};

/** The editor, mounted each time the dialog opens, so it starts from the saved list. */
const ProjectPhasesForm = ({
  processInstanceId,
  phases: savedPhases,
  onSaved,
}: Omit<ProjectPhasesDialogProps, 'isOpen' | 'onOpenChange' | 'finalFocus'> & {
  onSaved: () => void;
}) => {
  const t = useTranslations('projects.phases');
  const tProjects = useTranslations('projects');
  const tRoot = useTranslations();
  const getStatusLabel = useProjectStatusLabel();
  const getKindLabel = (kind: ProjectPhaseKind) =>
    tProjects(PROJECT_STATUS_LABEL_KEYS[kind]);
  const [phases, setPhases] = useState<ProjectPhaseDraft[]>(() =>
    savedPhases.map((phase) => ({
      id: phase.id,
      label: getStatusLabel(phase),
      color: phase.color,
    })),
  );
  const [invalidPhaseId, setInvalidPhaseId] = useState<string | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const newPhaseId = useRef<string | null>(null);
  const utils = trpc.useUtils();
  const updatePhases = trpc.projects.updatePhases.useMutation();
  const defaultPhases = getDefaultProjectPhases(getKindLabel);

  const nameOf = (id: string) =>
    phases.find((phase) => phase.id === id)?.label.trim() || t('unnamedPhase');

  const changePhases = (nextPhases: ProjectPhaseDraft[]) => {
    setPhases(nextPhases);
    setError(null);
  };

  const updatePhase = (id: string, change: Partial<ProjectPhaseDraft>) =>
    changePhases(
      phases.map((phase) =>
        phase.id === id ? { ...phase, ...change } : phase,
      ),
    );

  const addPhase = () => {
    const phase = createProjectPhase();
    newPhaseId.current = phase.id;
    changePhases(addProjectPhase({ phases, phase }));
  };

  const showConflict = (conflict: ProjectPhasesConflict) => {
    if (conflict.reason === 'phase_in_use') {
      setError(t('phaseInUseError', { count: conflict.projectCount }));
      return;
    }

    const phase = savedPhases.find(({ id }) => id === conflict.phaseId);
    setError(
      t.rich('phaseKindInUseError', {
        count: conflict.projectCount,
        phase: phase ? getStatusLabel(phase) : conflict.phaseId,
        bdi: (chunks) => <bdi>{chunks}</bdi>,
      }),
    );
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // React bubbles a submit through the portal to the setup form around the
    // dialog, which would create the project.
    event.stopPropagation();
    if (updatePhases.isPending) {
      return;
    }

    const unnamed = getUnnamedProjectPhase(phases);
    if (unnamed) {
      setInvalidPhaseId(unnamed.id);
      inputs.current.get(unnamed.id)?.focus();
      toast.error(t('nameRequired'));
      return;
    }

    updatePhases.mutate(
      {
        processInstanceId,
        phases: toSavedProjectPhases({ phases, getKindLabel }),
      },
      {
        onSuccess: () => {
          void utils.projects.getPhases.invalidate({ processInstanceId });
          void utils.projects.list.invalidate();
          void utils.projects.get.invalidate();
          toast.success(t('savedTitle'), {
            description: t('savedDescription'),
          });
          onSaved();
        },
        onError: (mutationError) => {
          const conflict = getProjectPhasesConflict(mutationError);
          if (conflict) {
            showConflict(conflict);
            return;
          }

          logger.error('Saving project phases failed', {
            error: mutationError,
            processInstanceId,
          });
          setError(t('saveError'));
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={handleFormSubmit} className="flex grow flex-col">
      <div className="flex flex-col gap-3 px-6 pt-6 pb-8">
        <div className="flex items-center justify-between gap-4 px-3">
          <span
            aria-hidden
            className="text-sm font-strong text-muted-foreground"
          >
            {t('phaseColumn')}
          </span>
          {isSameProjectPhases(phases, defaultPhases) ? null : (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => changePhases(defaultPhases)}
            >
              {t('resetAction')}
            </Button>
          )}
        </div>
        <div className="overflow-hidden rounded-lg border shadow-2xs">
          <ul className="flex flex-col">
            {phases.map((phase, index) => (
              <li
                key={phase.id}
                className="flex items-center gap-2 border-b bg-background px-3 py-2"
              >
                <ProjectPhaseColorPicker
                  phaseName={nameOf(phase.id)}
                  kind={getProjectPhaseKind({
                    index,
                    phaseCount: phases.length,
                  })}
                  color={phase.color}
                  onChange={(color) => updatePhase(phase.id, { color })}
                />
                <Input
                  ref={(node) => {
                    if (!node) {
                      inputs.current.delete(phase.id);
                      return;
                    }
                    inputs.current.set(phase.id, node);
                    if (newPhaseId.current === phase.id) {
                      newPhaseId.current = null;
                      node.focus();
                    }
                  }}
                  value={phase.label}
                  dir="auto"
                  maxLength={PROJECT_PHASE_LABEL_MAX_LENGTH}
                  placeholder={t('namePlaceholder')}
                  aria-label={t('nameLabel')}
                  aria-invalid={
                    (invalidPhaseId === phase.id && !phase.label.trim()) ||
                    undefined
                  }
                  className="h-11 min-w-0 flex-1 bg-background"
                  onChange={(event) => {
                    updatePhase(phase.id, { label: event.target.value });
                    if (event.target.value.trim()) {
                      setInvalidPhaseId(null);
                    }
                  }}
                />
                <ProjectPhaseRemoveButton
                  phaseName={nameOf(phase.id)}
                  lock={getProjectPhaseLock({
                    index,
                    phaseCount: phases.length,
                  })}
                  onRemove={() =>
                    changePhases(phases.filter(({ id }) => id !== phase.id))
                  }
                />
              </li>
            ))}
          </ul>
          <div className="px-3 py-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canAddProjectPhase(phases)}
              onClick={addPhase}
            >
              <LuPlus aria-hidden data-icon="inline-start" />
              {t('addAction')}
            </Button>
          </div>
          <div className="flex items-start gap-2 border-t bg-muted p-3 text-sm text-muted-foreground">
            <StatusDot
              {...getProjectStatusDot({
                status: { kind: 'dropped', color: null },
              })}
              className="mt-1.5"
            >
              {null}
            </StatusDot>
            <p>{t('reservedStatusesNote')}</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{t('help')}</p>
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {error}
        </p>
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />}>
          {tRoot('Cancel')}
        </DialogClose>
        <Button type="submit" aria-busy={updatePhases.isPending || undefined}>
          <PendingIcon isPending={updatePhases.isPending}>{null}</PendingIcon>
          {tRoot('Save')}
        </Button>
      </DialogFooter>
    </form>
  );
};

/**
 * The dot of a phase, which opens the swatches: Default, the dot of the
 * phase's place, then each color.
 */
const ProjectPhaseColorPicker = ({
  phaseName,
  kind,
  color,
  onChange,
}: {
  phaseName: string;
  /** The kind the phase's place gives it, which sets its default dot. */
  kind: ProjectPhaseKind;
  color: ProjectPhaseColor | null;
  onChange: (color: ProjectPhaseColor | null) => void;
}) => {
  const t = useTranslations('projects.phases');
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('colorLabel', { name: phaseName })}
                />
              }
            />
          }
        >
          <StatusDot
            {...getProjectStatusDot({ status: { kind, color } })}
            size="md"
          >
            {null}
          </StatusDot>
        </TooltipTrigger>
        <TooltipContent>{t('colorHint')}</TooltipContent>
      </Tooltip>
      <PopoverContent align="start" className="w-auto p-3">
        <RadioGroup
          aria-label={t('colorsLabel')}
          value={color ?? DEFAULT_COLOR}
          onValueChange={(value) =>
            onChange(
              PROJECT_PHASE_COLORS.find((option) => option === value) ?? null,
            )
          }
          className="flex flex-wrap gap-3"
        >
          <RadioGroupItem
            value={DEFAULT_COLOR}
            aria-label={t('defaultColorOption')}
            className={cn(SWATCH_CLASS, DEFAULT_SWATCH_CLASSES[kind])}
            onClick={() => setIsOpen(false)}
          />
          {PROJECT_PHASE_COLORS.map((option) => (
            <RadioGroupItem
              key={option}
              value={option}
              aria-label={t(COLOR_LABEL_KEYS[option])}
              className={cn(SWATCH_CLASS, COLOR_SWATCH_CLASSES[option])}
              onClick={() => setIsOpen(false)}
            />
          ))}
        </RadioGroup>
      </PopoverContent>
    </Popover>
  );
};

/** Removes a phase. The first and the last phase stay, and say why. */
const ProjectPhaseRemoveButton = ({
  phaseName,
  lock,
  onRemove,
}: {
  phaseName: string;
  lock: ProjectPhaseLock | null;
  onRemove: () => void;
}) => {
  const t = useTranslations('projects.phases');

  if (lock === null) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        aria-label={t('removeLabel', { name: phaseName })}
        onClick={onRemove}
      >
        <LuX aria-hidden />
      </Button>
    );
  }

  // Focusable while disabled, so the tooltip that says why reaches keyboard
  // users too.
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled
            focusableWhenDisabled
            className="text-muted-foreground aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-label={t(
              lock === 'first'
                ? 'firstPhaseLockedLabel'
                : 'lastPhaseLockedLabel',
            )}
          />
        }
      >
        <LuX aria-hidden />
      </TooltipTrigger>
      <TooltipContent>
        {t(lock === 'first' ? 'firstPhaseLockedHint' : 'lastPhaseLockedHint')}
      </TooltipContent>
    </Tooltip>
  );
};

/** A swatch: a dot with no radio mark, ringed when it is picked. */
const SWATCH_CLASS =
  'size-5 border-0 *:hidden data-checked:outline-2 data-checked:outline-offset-2 data-checked:outline-solid data-checked:outline-foreground';

const DEFAULT_SWATCH_CLASSES: Record<ProjectPhaseKind, string> = {
  not_started:
    'border-2 border-input bg-background data-checked:border-input data-checked:bg-background',
  in_progress: 'bg-primary data-checked:bg-primary',
  complete: 'bg-success data-checked:bg-success',
};

// The same tokens as the StatusDot swatches.
const COLOR_SWATCH_CLASSES: Record<ProjectPhaseColor, string> = {
  red: 'bg-destructive data-checked:bg-destructive',
  orange: 'bg-warning data-checked:bg-warning',
  yellow: 'bg-yellow-600 data-checked:bg-yellow-600',
  green: 'bg-success data-checked:bg-success',
  teal: 'bg-primary data-checked:bg-primary',
  blue: 'bg-blue-400 data-checked:bg-blue-400',
  purple: 'bg-purple-500 data-checked:bg-purple-500',
  gray: 'bg-muted-foreground data-checked:bg-muted-foreground',
};

/** Why the server refused the list, when it refused it for a project in a phase. */
const getProjectPhasesConflict = (
  error: unknown,
): ProjectPhasesConflict | undefined => {
  if (
    !isTRPCClientError(error) ||
    !error.data ||
    !('details' in error.data) ||
    typeof error.data.details !== 'object' ||
    error.data.details === null
  ) {
    return undefined;
  }
  const { details } = error.data;
  const projectCount =
    'projectCount' in details && typeof details.projectCount === 'number'
      ? details.projectCount
      : undefined;

  if (projectCount === undefined) {
    return undefined;
  }

  if (
    'reason' in details &&
    details.reason === 'phase_kind_in_use' &&
    'phaseId' in details &&
    typeof details.phaseId === 'string'
  ) {
    return {
      reason: 'phase_kind_in_use',
      projectCount,
      phaseId: details.phaseId,
    };
  }

  if ('reason' in details && details.reason === 'phase_in_use') {
    return { reason: 'phase_in_use', projectCount };
  }

  return undefined;
};
