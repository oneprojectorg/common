'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ListedProject } from '@op/api/encoders';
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
import { Skeleton } from '@op/sense/Skeleton';
import { type RefObject, Suspense } from 'react';
import { LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PendingIcon } from '../ProjectPage/PendingIcon';
import {
  ProjectStewardsEditorFields,
  useProjectStewardsMutations,
} from '../ProjectPage/ProjectStewardsEditorFields';
import { useNotBuiltYet } from '../notBuiltYet';

interface ProcessProjectStewardsDialogProps {
  project: Pick<ListedProject, 'name' | 'slug'>;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Where focus goes when the dialog closes. Omit for the control that opened it. */
  finalFocus?: RefObject<HTMLButtonElement | null>;
}

/**
 * Change the stewards of one project from the process's Projects tab: remove
 * a steward or an ask, and add any organization on Common. Each change saves
 * at once; Done only closes.
 */
export const ProcessProjectStewardsDialog = ({
  project,
  isOpen,
  onOpenChange,
  finalFocus,
}: ProcessProjectStewardsDialogProps) => {
  const t = useTranslations('projects.processTab');
  const tRoot = useTranslations();

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{t('stewardsDialogTitle')}</DialogTitle>
          <DialogDescription>
            <bdi>{project.name}</bdi>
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
        <APIErrorBoundary fallbacks={{ default: () => <StewardsLoadError /> }}>
          <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
            <ProcessProjectStewardsEditor
              slug={project.slug}
              onDone={() => onOpenChange(false)}
            />
          </Suspense>
        </APIErrorBoundary>
      </DialogContent>
    </Dialog>
  );
};

const ProcessProjectStewardsEditor = ({
  slug,
  onDone,
}: {
  slug: string;
  onDone: () => void;
}) => {
  const t = useTranslations('projects.processTab');
  const tRoot = useTranslations();
  const showNotBuiltYet = useNotBuiltYet();
  const [project] = trpc.projects.get.useSuspenseQuery({ slug });
  const mutations = useProjectStewardsMutations(project);
  const processRunnerProfileId = useProcessRunnerProfileId(
    project.processInstanceId,
  );

  return (
    <>
      <div className="flex flex-col gap-4 px-6 pt-6 pb-8">
        <ProjectStewardsEditorFields
          project={project}
          mutations={mutations}
          onInvite={() =>
            showNotBuiltYet('process_projects_steward_invite_email')
          }
          getAcceptedStewardDetail={(steward) =>
            steward.id === processRunnerProfileId
              ? t('processRunnerStewardStatus')
              : t('stewardStatus')
          }
        />
      </div>
      <DialogFooter>
        <Button aria-busy={mutations.isSaving || undefined} onClick={onDone}>
          <PendingIcon isPending={mutations.isSaving}>{null}</PendingIcon>
          {tRoot('Done')}
        </Button>
      </DialogFooter>
    </>
  );
};

/** The profile that runs the process: its steward, else its owner. */
const useProcessRunnerProfileId = (processInstanceId: string | null) => {
  const { data: instance } = trpc.decision.getInstance.useQuery(
    { instanceId: processInstanceId ?? '' },
    { enabled: processInstanceId !== null },
  );

  return instance?.steward?.id ?? instance?.owner?.id ?? null;
};

const StewardsLoadError = () => {
  const t = useTranslations('projects.stewards');

  return (
    <p role="alert" className="text-muted-foreground">
      {t('loadError')}
    </p>
  );
};
