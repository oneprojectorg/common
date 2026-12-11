'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import type { ProcessInstance } from '@op/api/encoders';
import type { ProcessNoun } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import { toast } from '@op/sense/Toast';
import { prefersReducedMotion } from '@op/sense/hooks/use-reduced-motion';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  getDevelopNoun,
  getInstanceDevelopPlaceholder,
} from '../developPlaceholder';
import { ProcessAdminAboutSection } from './ProcessAdminAboutSection';
import { ProcessAdminFrame } from './ProcessAdminFrame';
import { ProcessAdminHero } from './ProcessAdminHero';
import { ProcessAdminLoadError } from './ProcessAdminLoadError';
import {
  PhaseTimelineSkeleton,
  ProcessAdminOverviewSkeleton,
} from './ProcessAdminOverviewSkeleton';
import { ProcessAdminPhaseTimeline } from './ProcessAdminPhaseTimeline';
import { ProcessAdminPinnedResources } from './ProcessAdminPinnedResources';
import { canAddPhase } from './adminPhaseKind';
import {
  type ProcessAdminStatus,
  getProcessAdminStatus,
  isProcessOpen,
} from './processAdminStatus';
import { useCanManageProcess } from './useCanManageProcess';
import { useCreatePhase } from './useCreatePhase';
import { LaunchHandoffContext, useLaunchPlay } from './useLaunchPlay';
import { useLaunchScrollKeep } from './useLaunchScrollKeep';
import { useProcessAdminDecision } from './useProcessAdminDecision';
import { useSaveInstance } from './useSaveInstance';

const RAIL_MORPH_MS = 520;

const ProcessAdminAddPhaseMenu = dynamic(
  () =>
    import('./ProcessAdminAddPhaseMenu').then(
      (module) => module.ProcessAdminAddPhaseMenu,
    ),
  { loading: () => null },
);
const DevelopComingSoonDialog = dynamic(
  () =>
    import('../DevelopComingSoonDialog').then(
      (module) => module.DevelopComingSoonDialog,
    ),
  { loading: () => null },
);
const DevelopPlaceholderDeleteButton = dynamic(
  () =>
    import('./DevelopPlaceholderDeleteButton').then(
      (module) => module.DevelopPlaceholderDeleteButton,
    ),
  { loading: () => null },
);

interface ProcessAdminOverviewProps {
  slug: string;
  /**
   * Whether participants can act on the process (`isProcessOpen`). Computed on
   * the server, because the check reads the clock and would otherwise differ
   * between server and client. The overview refreshes the page when a refetch
   * changes what it depends on.
   */
  isOpen: boolean;
  /**
   * The About body, server-rendered by the page (RichTextRenderer), so it
   * ships as HTML. Null when the stored body holds nothing to show.
   */
  aboutSlot: ReactNode;
}

/** The process page for one process, at /decisions/[slug]: an admin edits it, every other reader reads it. */
export function ProcessAdminOverview({
  slug,
  isOpen,
  aboutSlot,
}: ProcessAdminOverviewProps) {
  return (
    <APIErrorBoundary
      fallbacks={{
        default: () => (
          <ProcessAdminFrame slug={slug}>
            <ProcessAdminLoadError subject="overview" />
          </ProcessAdminFrame>
        ),
      }}
    >
      <Suspense fallback={<ProcessAdminOverviewSkeleton />}>
        <ProcessAdminOverviewSuspense
          slug={slug}
          isOpen={isOpen}
          aboutSlot={aboutSlot}
        />
      </Suspense>
    </APIErrorBoundary>
  );
}

function ProcessAdminOverviewSuspense({
  slug: draftSlug,
  isOpen: isOpenOnLoad,
  aboutSlot,
}: ProcessAdminOverviewProps) {
  const t = useTranslations('decisions.processAdmin');
  const utils = trpc.useUtils();
  const mainRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollKeep = useLaunchScrollKeep({ slug: draftSlug, scrollRef });
  const launch = useLaunchPlay({
    slug: draftSlug,
    onFocus: () => mainRef.current?.focus({ preventScroll: true }),
    onLive: () => {
      scrollKeep.keep();
      toast.success(
        t.rich('launchLiveToast', {
          name: decisionProfile.name,
          bdi: (chunks) => <bdi>{chunks}</bdi>,
        }),
      );
    },
  });
  const slug = launch.pageSlug;
  const [decisionProfile] = useProcessAdminDecision(slug);
  const instance = decisionProfile.processInstance;
  const status = getProcessAdminStatus(instance.status);
  const canManage = useCanManageProcess(slug);
  // The server decides this for the page it renders; the live process launched here has none yet.
  const isOpen = launch.isLive
    ? isProcessOpen({
        status: instance.status,
        phases: instance.instanceData.phases,
      })
    : isOpenOnLoad;
  const draft = launch.isPlaying
    ? utils.decision.getDecisionBySlug.getData({ slug: draftSlug })
    : undefined;
  // The launched draft's address is gone: a refresh would load a missing page.
  useRefreshWhenOpenInputsChange({ instance, isPaused: launch.isLive });

  return (
    <LaunchHandoffContext
      value={{
        ...launch.handoff,
        onGoLive: (liveSlug) => {
          scrollKeep.onGoLive(liveSlug);
          launch.handoff.onGoLive(liveSlug);
        },
      }}
    >
      <ProcessAdminFrame
        slug={slug}
        process={{ name: decisionProfile.name, instance }}
        launchedFrom={
          draft
            ? { slug: draftSlug, instance: draft.processInstance }
            : undefined
        }
        isBusy={launch.isWaiting}
        scrollRef={scrollRef}
      >
        <main
          ref={mainRef}
          tabIndex={-1}
          className="flex flex-col outline-none"
        >
          <ProcessAdminHero
            slug={slug}
            name={decisionProfile.name}
            instance={instance}
            status={status}
            isOpen={isOpen}
            canManage={canManage}
          />
          <div className="mx-auto flex w-full max-w-272 flex-col gap-12 px-4 py-6 md:flex-row md:px-6 md:py-12 lg:gap-24">
            <div className="flex min-w-0 flex-col gap-10 md:w-xs md:shrink-0 lg:w-96">
              <ProcessAdminPhaseRail
                slug={slug}
                instance={instance}
                phases={instance.phases}
                currentStateId={instance.currentStateId}
                templates={instance.instanceData}
                developPlaceholder={getInstanceDevelopPlaceholder(instance)}
                isOpen={isOpen}
                status={status}
                canManage={canManage}
                isLaunching={launch.isPlaying}
              />
              {instance.profileId ? (
                <ProcessAdminPinnedResources
                  profileId={instance.profileId}
                  canManage={canManage}
                />
              ) : null}
            </div>
            <ProcessAdminAboutSection
              slug={slug}
              instanceId={instance.id}
              status={status}
              body={instance.instanceData.overview?.body}
              description={instance.description}
              aboutSlot={aboutSlot}
              canManage={canManage}
            />
          </div>
        </main>
      </ProcessAdminFrame>
    </LaunchHandoffContext>
  );
}

function ProcessAdminPhaseRail({
  slug,
  instance,
  phases,
  currentStateId,
  templates,
  developPlaceholder,
  isOpen,
  status,
  canManage,
  isLaunching,
}: Pick<
  ComponentProps<typeof ProcessAdminPhaseTimeline>,
  'slug' | 'phases' | 'currentStateId' | 'templates' | 'developPlaceholder'
> & {
  instance: Pick<ProcessInstance, 'id'>;
  isOpen: boolean;
  status: ProcessAdminStatus;
  canManage: boolean;
  isLaunching: boolean;
}) {
  const instanceId = instance.id;
  const listRef = useLaunchHeightMorph(isLaunching);
  const t = useTranslations('decisions');
  const tShared = useTranslations();
  const isDraft = status === 'draft';
  const [isEditingLaunched, setIsEditingLaunched] = useState(false);
  const [addedId, setAddedId] = useState<string | null>(null);
  const clearAddedId = useCallback(() => setAddedId(null), []);
  const isEditing = canManage && (isDraft || isEditingLaunched);
  const createPhase = useCreatePhase(slug);
  const saveInstance = useSaveInstance(slug);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addPhaseRef = useRef<HTMLButtonElement>(null);

  const developNoun = developPlaceholder?.noun ?? getDevelopNoun(undefined);

  // The rail owns the delete: the placeholder card and its dialogs unmount when the save lands.
  const deleteDevelopPlaceholder = () =>
    saveInstance.mutate(
      { instanceId, developPlaceholder: null },
      {
        onSuccess: () => {
          toast.success(
            t('developPlaceholderDeletedSuccess', {
              phaseName: t('developPlaceholderName', { noun: developNoun }),
            }),
          );
          requestAnimationFrame(() =>
            (addPhaseRef.current ?? headingRef.current)?.focus(),
          );
        },
      },
    );

  if (!canManage && phases.length === 0) {
    return null;
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <Header2 ref={headingRef} tabIndex={-1} className="text-label">
          {t('processOverviewHeading')}
        </Header2>
        {canManage && !isDraft && phases.length > 0 ? (
          <Button
            variant="link"
            size="inline"
            className="text-label"
            data-launch="edit-a"
            onClick={() => setIsEditingLaunched((editing) => !editing)}
            aria-label={
              isEditingLaunched ? undefined : t('processAdmin.editPhases')
            }
          >
            {isEditingLaunched ? (
              tShared('Done')
            ) : (
              <>
                <LuPencil
                  data-icon="inline-start"
                  className="size-3.5"
                  aria-hidden
                />
                {tShared('Edit')}
              </>
            )}
          </Button>
        ) : null}
      </div>
      <div ref={listRef} className="flex flex-col gap-4">
        {phases.length > 0 ? (
          <APIErrorBoundary
            fallbacks={{
              default: () => <ProcessAdminLoadError subject="overview" />,
            }}
          >
            <Suspense fallback={<PhaseTimelineSkeleton />}>
              <ProcessAdminPhaseTimeline
                slug={slug}
                phases={phases}
                processInstanceId={instanceId}
                currentStateId={currentStateId}
                templates={templates}
                developPlaceholder={developPlaceholder}
                developPlaceholderAction={
                  <DevelopPlaceholderLearnMore
                    instance={instance}
                    noun={developNoun}
                    onDelete={deleteDevelopPlaceholder}
                    isDeleting={saveInstance.isPending}
                  />
                }
                hasStarted={isOpen}
                isEditing={isEditing}
                isDraft={isDraft}
                canAdvance={status === 'live' && canManage}
                canManage={canManage}
                reorder={canManage ? { instanceId, isDraft } : undefined}
                highlightedId={addedId}
                onHighlightEnd={clearAddedId}
              />
            </Suspense>
          </APIErrorBoundary>
        ) : null}
        {canManage &&
        canAddPhase({ status, phases, currentStateId }) &&
        (isEditing || phases.length === 0) ? (
          <ProcessAdminAddPhaseMenu
            instance={instance}
            phases={phases}
            createPhase={createPhase}
            saveInstance={saveInstance}
            hasDevelopPlaceholder={developPlaceholder != null}
            triggerRef={addPhaseRef}
            onAdd={() => setIsEditingLaunched(true)}
            onAdded={setAddedId}
          />
        ) : null}
      </div>
    </section>
  );
}

function DevelopPlaceholderLearnMore({
  instance,
  noun,
  onDelete,
  isDeleting,
}: {
  instance: Pick<ProcessInstance, 'id'>;
  noun: ProcessNoun;
  onDelete: () => void;
  isDeleting: boolean;
}) {
  const t = useTranslations('decisions');
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setIsOpen(true)}
        aria-label={t('developPlaceholderLearnMoreLabel', {
          phaseName: t('developPlaceholderName', { noun }),
        })}
      >
        {t('developPlaceholderLearnMoreAction')}
      </Button>
      <DevelopComingSoonDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        instance={instance}
        footerStart={
          <DevelopPlaceholderDeleteButton
            noun={noun}
            onConfirm={onDelete}
            isPending={isDeleting}
          />
        }
      />
    </>
  );
}

/** Eases the rail from its draft height to its live height while the launch plays. */
function useLaunchHeightMorph(isLaunching: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const settledHeight = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (!isLaunching && ref.current) {
      settledHeight.current = ref.current.offsetHeight;
    }
  });

  useLayoutEffect(() => {
    const element = ref.current;
    const from = settledHeight.current;
    if (!isLaunching || !element || from === null || prefersReducedMotion()) {
      return;
    }
    const to = element.offsetHeight;
    element.style.overflow = 'hidden';
    element.style.height = `${from}px`;
    // Lays the old height out first, so the change to the new one transitions.
    void element.offsetHeight;
    element.style.transition = `height ${RAIL_MORPH_MS}ms var(--ease-launch)`;
    element.style.height = `${to}px`;
    const release = () => {
      element.style.removeProperty('overflow');
      element.style.removeProperty('height');
      element.style.removeProperty('transition');
    };
    // Back to its own height once eased, so content that changes later is not clipped.
    const timer = setTimeout(release, RAIL_MORPH_MS);
    return () => {
      clearTimeout(timer);
      release();
    };
  }, [isLaunching]);

  return ref;
}

/** Re-renders the page on the server when a refetch changes the status or first phase, so `isOpen` reads the clock again. */
function useRefreshWhenOpenInputsChange({
  instance,
  isPaused,
}: {
  instance: ProcessInstance;
  isPaused: boolean;
}) {
  const router = useRouter();
  const phases = instance.instanceData.phases;
  const openInputs = JSON.stringify([
    instance.status,
    phases?.length ?? 0,
    phases?.[0]?.startDate,
  ]);
  const renderedInputs = useRef(openInputs);

  useEffect(() => {
    if (renderedInputs.current === openInputs) {
      return;
    }
    renderedInputs.current = openInputs;
    if (!isPaused) {
      router.refresh();
    }
  }, [openInputs, isPaused, router]);
}
