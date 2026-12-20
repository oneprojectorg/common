'use client';

import { isTRPCClientError, trpc } from '@op/api/client';
import {
  PROJECT_PHASE_KINDS,
  PROJECT_PHASE_LABEL_MAX_LENGTH,
  type ProjectPhase,
  type ProjectPhaseKind,
  type ProjectPhaseStatus,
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { Input } from '@op/sense/Input';
import { type Announcements, DragHandle, Sortable } from '@op/sense/Sortable';
import { StatusDot } from '@op/sense/StatusDot';
import { toast } from '@op/sense/Toast';
import { type FormEvent, type RefObject, useRef, useState } from 'react';
import { LuPlus, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from '../ProjectPage/PendingIcon';
import {
  PROJECT_STATUS_INTENTS,
  PROJECT_STATUS_LABEL_KEYS,
  useProjectStatusLabel,
} from '../projectStatus';
import {
  type ProjectPhasesProblem,
  addProjectPhase,
  canAddProjectPhase,
  canRemoveProjectPhase,
  createProjectPhase,
  getDefaultProjectPhases,
  getProjectPhasesProblem,
  isSameProjectPhases,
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

/**
 * The phases every project of a process moves through: add, rename, reorder
 * (drag, or the handle with the keyboard), set what each means, and remove.
 * The server refuses to remove a phase that a project has or had.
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
  const [phases, setPhases] = useState<ProjectPhase[]>(() =>
    savedPhases.map((phase) => ({
      id: phase.id,
      label: getStatusLabel(phase),
      kind: phase.kind,
    })),
  );
  const [invalidPhaseId, setInvalidPhaseId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const newPhaseId = useRef<string | null>(null);
  const utils = trpc.useUtils();
  const updatePhases = trpc.projects.updatePhases.useMutation();
  const defaultPhases = getDefaultProjectPhases(getKindLabel);

  const nameOf = (id: string | number) =>
    phases.find((phase) => phase.id === String(id))?.label.trim() ||
    t('unnamedPhase');
  const positionOf = (id: string | number) =>
    phases.findIndex((phase) => phase.id === String(id)) + 1;

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('pickedUp', {
        name: nameOf(active.id),
        position: positionOf(active.id),
        total: phases.length,
      }),
    onDragOver: ({ active, over }) =>
      over
        ? t('movedOver', {
            name: nameOf(active.id),
            position: positionOf(over.id),
            total: phases.length,
          })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t('droppedAt', {
            name: nameOf(active.id),
            position: positionOf(over.id),
            total: phases.length,
          })
        : t('cancelled', { name: nameOf(active.id) }),
    onDragCancel: ({ active }) => t('cancelled', { name: nameOf(active.id) }),
  };

  const changePhases = (nextPhases: ProjectPhase[]) => {
    setPhases(nextPhases);
    setError(null);
  };

  const updatePhase = (id: string, change: Partial<ProjectPhase>) =>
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

  const showProblem = ({
    problem,
    phaseId,
  }: {
    problem: ProjectPhasesProblem;
    phaseId?: string;
  }) => {
    if (problem === 'emptyName' && phaseId) {
      setInvalidPhaseId(phaseId);
      inputs.current.get(phaseId)?.focus();
      toast.error(t('nameRequired'));
      return;
    }

    setError(t('onlyDroppedPhasesError'));
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // React bubbles a submit through the portal to the setup form around the
    // dialog, which would create the project.
    event.stopPropagation();
    if (updatePhases.isPending) {
      return;
    }

    const problem = getProjectPhasesProblem(phases);
    if (problem) {
      showProblem(problem);
      return;
    }

    updatePhases.mutate(
      {
        processInstanceId,
        phases: phases.map((phase) => ({
          ...phase,
          label: phase.label.trim(),
        })),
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
          const projectCount = getRemovedPhaseProjectCount(mutationError);
          if (projectCount !== undefined) {
            setError(t('phaseInUseError', { count: projectCount }));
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
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm font-strong text-muted-foreground">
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
          <Sortable
            items={phases}
            onChange={(reordered) => changePhases(reordered)}
            dragTrigger="handle"
            getItemLabel={(phase) => nameOf(phase.id)}
            aria-label={t('listLabel')}
            accessibility={{
              announcements,
              screenReaderInstructions: { draggable: t('reorderInstructions') },
            }}
            itemClassName="border-b"
          >
            {(phase, { dragHandleProps }) => (
              <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-2 bg-background px-3 py-2">
                <DragHandle
                  {...dragHandleProps}
                  aria-label={t('moveLabel', { name: nameOf(phase.id) })}
                />
                <ProjectPhaseKindMenu
                  phaseName={nameOf(phase.id)}
                  kind={phase.kind}
                  getKindLabel={getKindLabel}
                  onChange={(kind) => updatePhase(phase.id, { kind })}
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
                  className="h-11 bg-background"
                  onChange={(event) => {
                    updatePhase(phase.id, { label: event.target.value });
                    if (event.target.value.trim()) {
                      setInvalidPhaseId(null);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  disabled={!canRemoveProjectPhase(phases)}
                  aria-label={t('removeLabel', { name: nameOf(phase.id) })}
                  onClick={() =>
                    changePhases(phases.filter(({ id }) => id !== phase.id))
                  }
                >
                  <LuX aria-hidden />
                </Button>
              </div>
            )}
          </Sortable>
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

/** The dot of a phase, which opens the choice of what the phase means. */
const ProjectPhaseKindMenu = ({
  phaseName,
  kind,
  getKindLabel,
  onChange,
}: {
  phaseName: string;
  kind: ProjectPhaseKind;
  getKindLabel: (kind: ProjectPhaseKind) => string;
  onChange: (kind: ProjectPhaseKind) => void;
}) => {
  const t = useTranslations('projects.phases');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('kindLabel', {
              name: phaseName,
              kind: getKindLabel(kind),
            })}
          />
        }
      >
        <StatusDot intent={PROJECT_STATUS_INTENTS[kind]} size="md">
          {null}
        </StatusDot>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuRadioGroup
          value={kind}
          onValueChange={(value) => {
            const nextKind = PROJECT_PHASE_KINDS.find((item) => item === value);
            if (nextKind) {
              onChange(nextKind);
            }
          }}
        >
          {PROJECT_PHASE_KINDS.map((phaseKind) => (
            <DropdownMenuRadioItem key={phaseKind} value={phaseKind}>
              <StatusDot intent={PROJECT_STATUS_INTENTS[phaseKind]}>
                {getKindLabel(phaseKind)}
              </StatusDot>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** The number of projects in a removed phase, when the save was refused for it. */
const getRemovedPhaseProjectCount = (error: unknown): number | undefined => {
  if (
    !isTRPCClientError(error) ||
    !error.data ||
    !('details' in error.data) ||
    typeof error.data.details !== 'object' ||
    error.data.details === null ||
    !('projectCount' in error.data.details)
  ) {
    return undefined;
  }
  const { projectCount } = error.data.details;

  return typeof projectCount === 'number' ? projectCount : undefined;
};
