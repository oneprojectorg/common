'use client';

import { useCanLinkToProfile } from '@/hooks/useCanLinkToProfile';
import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import type { ProcessInstance } from '@op/api/encoders';
import { Button } from '@op/sense/Button';
import { Header2 } from '@op/sense/Header';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { useRouter } from 'next/navigation';
import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';
import { Link } from '@/lib/i18n/routing';

import { ButtonLink } from '@/components/ButtonLink';

import { DecisionHero } from '../DecisionHero';
import { DecisionHeroBanner } from '../DecisionHeroBanner';
import {
  OverviewPinnedResourcesSuspense,
  PinnedResourcesError,
  PinnedResourcesSkeleton,
} from '../OverviewPinnedResources';
import { AdminEmptyState } from './AdminEmptyState';
import { KeepChangesDialog } from './KeepChangesDialog';
import { ProcessAdminAbout } from './ProcessAdminAbout';
import { ProcessAdminAddPhaseMenu } from './ProcessAdminAddPhaseMenu';
import { ProcessAdminBanner } from './ProcessAdminBanner';
import { ProcessAdminFrame } from './ProcessAdminFrame';
import { ProcessAdminLoadError } from './ProcessAdminLoadError';
import {
  PhaseTimelineSkeleton,
  ProcessAdminOverviewSkeleton,
} from './ProcessAdminOverviewSkeleton';
import { ProcessAdminPhaseTimeline } from './ProcessAdminPhaseTimeline';
import { ProcessAdminStewardMenu } from './ProcessAdminSteward';
import { ProcessAdminTitle } from './ProcessAdminTitle';
import { canAddPhase } from './adminPhaseKind';
import {
  type ProcessAdminStatus,
  getProcessAdminStatus,
} from './processAdminStatus';
import { useProcessAdminDecision } from './useProcessAdminDecision';
import { useUnsavedPhases } from './useUnsavedPhases';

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

/** Read-only admin home for one process, at /decisions/[slug]/manage. */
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
  slug,
  isOpen,
  aboutSlot,
}: ProcessAdminOverviewProps) {
  const [decisionProfile] = useProcessAdminDecision(slug);
  const instance = decisionProfile.processInstance;
  const status = getProcessAdminStatus(instance.status);
  const t = useTranslations('decisions.processAdmin');
  useRefreshWhenOpenInputsChange(instance);

  return (
    <ProcessAdminFrame
      slug={slug}
      process={{ name: decisionProfile.name, instance }}
    >
      <main className="flex flex-col">
        <ProcessAdminHero
          slug={slug}
          name={decisionProfile.name}
          instance={instance}
          status={status}
          showBrowseProposals={isOpen}
        />
        <div className="mx-auto flex w-full max-w-272 flex-col gap-12 px-4 py-6 md:flex-row md:px-6 md:py-12 lg:gap-24">
          <div className="flex min-w-0 flex-1 flex-col gap-10">
            <ProcessAdminPhaseRail
              slug={slug}
              instanceId={instance.id}
              phases={instance.phases}
              currentStateId={instance.currentStateId}
              templates={instance.instanceData}
              isOpen={isOpen}
              status={status}
            />
            {instance.profileId ? (
              <APIErrorBoundary
                fallbacks={{ default: () => <PinnedResourcesError /> }}
              >
                <Suspense fallback={<PinnedResourcesSkeleton />}>
                  <OverviewPinnedResourcesSuspense
                    profileId={instance.profileId}
                    emptyState={
                      <AdminEmptyState
                        title={t('noResourcesTitle')}
                        description={t('noResourcesDescription')}
                      />
                    }
                  />
                </Suspense>
              </APIErrorBoundary>
            ) : null}
          </div>
          <ProcessAdminAbout
            slug={slug}
            instanceId={instance.id}
            status={status}
            body={instance.instanceData.overview?.body}
            description={instance.description}
            aboutSlot={aboutSlot}
          />
        </div>
      </main>
    </ProcessAdminFrame>
  );
}

function ProcessAdminHero({
  slug,
  name,
  instance,
  status,
  showBrowseProposals,
}: {
  slug: string;
  name: string;
  instance: ProcessInstance;
  status: ProcessAdminStatus;
  showBrowseProposals: boolean;
}) {
  const t = useTranslations('decisions');
  const canLinkToProfile = useCanLinkToProfile();
  const overview = instance.instanceData.overview;
  const hasImage = Boolean(getPublicUrl(overview?.heroImage));
  const steward = instance.steward;
  const stewardSlug = canLinkToProfile ? steward?.slug : undefined;

  const stewardAvatar = steward ? (
    <ProfileAvatar
      name={steward.name}
      {...getAvatarImageProps(getPublicUrl(steward.avatarImage?.name))}
      alt=""
      size="sm"
    />
  ) : null;
  // A draft's menu draws the avatar beside the name, so a new choice shows both while it saves.
  const isStewardMenu = status === 'draft' && Boolean(steward);

  const renderStewardName = (chunks: ReactNode) => {
    const plain = stewardSlug ? (
      <Link href={`/profile/${stewardSlug}`} className="underline">
        <bdi>{chunks}</bdi>
      </Link>
    ) : (
      <bdi>{chunks}</bdi>
    );
    if (!isStewardMenu || !steward) {
      return plain;
    }
    const plainWithAvatar = (
      <span className="inline-flex items-center gap-1.5">
        {stewardAvatar}
        {plain}
      </span>
    );
    return (
      <APIErrorBoundary fallbacks={{ default: () => plainWithAvatar }}>
        <Suspense fallback={plainWithAvatar}>
          <ProcessAdminStewardMenu
            slug={slug}
            instance={instance}
            name={steward.name}
            fallback={plainWithAvatar}
          />
        </Suspense>
      </APIErrorBoundary>
    );
  };

  const stewardLine = steward ? (
    <p className="flex items-center justify-center gap-1.5">
      {isStewardMenu ? null : stewardAvatar}
      <span className="flex items-center gap-1">
        {t.rich('processAdmin.stewardedBy', {
          name: steward.name,
          steward: renderStewardName,
        })}
      </span>
    </p>
  ) : undefined;
  // A deleted steward profile leaves a draft with none; an admin who may choose one can do it here.
  const chooseStewardLine =
    status === 'draft' && !steward ? (
      <APIErrorBoundary fallbacks={{ default: () => null }}>
        <Suspense fallback={null}>
          <ProcessAdminStewardMenu
            slug={slug}
            instance={instance}
            name={null}
            fallback={null}
          />
        </Suspense>
      </APIErrorBoundary>
    ) : undefined;

  return (
    <DecisionHeroBanner heroImagePath={overview?.heroImage}>
      <ProcessAdminBanner
        slug={slug}
        instanceId={instance.id}
        heroImagePath={overview?.heroImage}
      />
      <div className="mx-auto flex w-full flex-col items-center px-4 pt-16 pb-8 md:w-1/2 md:px-6 md:pb-16">
        <DecisionHero
          title={name}
          titleSlot={
            status === 'draft' ? (
              <ProcessAdminTitle
                slug={slug}
                instanceId={instance.id}
                name={name}
                hasImage={hasImage}
              />
            ) : undefined
          }
          hasImage={hasImage}
          showTranslateLink={false}
          className="gap-3"
          description={stewardLine ?? chooseStewardLine}
        >
          {showBrowseProposals ? (
            <ButtonLink
              href={`/decisions/${slug}/current`}
              variant="outline"
              className="mt-8 self-center"
            >
              {t('browseProposalsAction')}
            </ButtonLink>
          ) : null}
        </DecisionHero>
      </div>
    </DecisionHeroBanner>
  );
}

function ProcessAdminPhaseRail({
  slug,
  instanceId,
  phases,
  currentStateId,
  templates,
  isOpen,
  status,
}: Pick<
  ComponentProps<typeof ProcessAdminPhaseTimeline>,
  'slug' | 'phases' | 'currentStateId' | 'templates'
> & { instanceId: string; isOpen: boolean; status: ProcessAdminStatus }) {
  const t = useTranslations('decisions');
  const tShared = useTranslations();
  const isDraft = status === 'draft';
  const [isEditingLaunched, setIsEditingLaunched] = useState(false);
  const [isConfirmingDone, setIsConfirmingDone] = useState(false);
  const isEditing = isDraft || isEditingLaunched;
  const unsavedPhases = useUnsavedPhases({ slug, instanceId, phases });
  const { phases: shownPhases } = unsavedPhases;
  const stopEditing = () => setIsEditingLaunched(false);
  let unsavedStatus: string | null = null;
  if (unsavedPhases.unsavedCount > 0) {
    unsavedStatus = unsavedPhases.isSaving
      ? t('processAdmin.savingPhases')
      : t('processAdmin.unsavedPhases', { count: unsavedPhases.unsavedCount });
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <Header2 className="text-label">{t('processOverviewHeading')}</Header2>
        {!isDraft && shownPhases.length > 0 ? (
          <Button
            variant="link"
            size="inline"
            className="text-label"
            disabled={unsavedPhases.isSaving}
            focusableWhenDisabled
            onClick={() => {
              if (!isEditingLaunched) {
                setIsEditingLaunched(true);
              } else if (unsavedPhases.unsavedCount > 0) {
                setIsConfirmingDone(true);
              } else {
                stopEditing();
              }
            }}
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
      {shownPhases.length > 0 ? (
        <APIErrorBoundary
          fallbacks={{
            default: () => <ProcessAdminLoadError subject="overview" />,
          }}
        >
          <Suspense fallback={<PhaseTimelineSkeleton />}>
            <ProcessAdminPhaseTimeline
              slug={slug}
              phases={shownPhases}
              processInstanceId={instanceId}
              currentStateId={currentStateId}
              templates={templates}
              hasStarted={isOpen}
              isEditing={isEditing}
              hasLinks={unsavedPhases.unsavedCount === 0}
              reorder={{ instanceId, isDraft }}
            />
          </Suspense>
        </APIErrorBoundary>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {unsavedStatus}
      </p>
      {unsavedStatus ? (
        <p aria-hidden className="text-sm text-muted-foreground">
          {unsavedStatus}
        </p>
      ) : null}
      {canAddPhase({ status, phases, currentStateId }) &&
      (isEditing || shownPhases.length === 0) ? (
        <ProcessAdminAddPhaseMenu
          phases={shownPhases}
          isAdding={unsavedPhases.isSaving}
          onAdd={(phase) => {
            setIsEditingLaunched(true);
            if (isDraft) {
              void unsavedPhases.create(phase);
            } else {
              unsavedPhases.stage(phase);
            }
          }}
        />
      ) : null}
      <KeepChangesDialog
        description={t('processAdmin.keepPhaseChangesDescription')}
        open={isConfirmingDone}
        onOpenChange={setIsConfirmingDone}
        onDiscard={() => {
          unsavedPhases.discard();
          stopEditing();
        }}
        onSave={() => void unsavedPhases.save(stopEditing)}
      />
    </section>
  );
}

/** Re-renders the page on the server when a refetch changes the status or first phase, so `isOpen` reads the clock again. */
function useRefreshWhenOpenInputsChange(instance: ProcessInstance) {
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
    router.refresh();
  }, [openInputs, router]);
}
