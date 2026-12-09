'use client';

import { useCanLinkToProfile } from '@/hooks/useCanLinkToProfile';
import { getPublicUrl } from '@/utils';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { getAvatarImageProps } from '@/utils/getAvatarImageProps';
import type { ProcessInstance } from '@op/api/encoders';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import dynamic from 'next/dynamic';
import { Suspense, type ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';
import { Link } from '@/lib/i18n/routing';

import { ButtonLink } from '@/components/ButtonLink';

import { DecisionHero, DecisionHeroTitle } from '../DecisionHero';
import { DecisionHeroBanner } from '../DecisionHeroBanner';
import { ProcessAdminStewardMenu } from './ProcessAdminSteward';
import type { ProcessAdminStatus } from './processAdminStatus';

const ProcessAdminBanner = dynamic(
  () =>
    import('./ProcessAdminBanner').then((module) => module.ProcessAdminBanner),
  { loading: () => null },
);
const ProcessAdminTitle = dynamic(() =>
  import('./ProcessAdminTitle').then((module) => module.ProcessAdminTitle),
);

interface ProcessAdminHeroProps {
  slug: string;
  name: string;
  instance: ProcessInstance;
  status: ProcessAdminStatus;
  showBrowseProposals: boolean;
  /** Shows the banner, title and steward controls. */
  canManage: boolean;
}

/** The overview's banner, title and steward line. */
export function ProcessAdminHero({
  slug,
  name,
  instance,
  status,
  showBrowseProposals,
  canManage,
}: ProcessAdminHeroProps) {
  const t = useTranslations('decisions');
  const canLinkToProfile = useCanLinkToProfile();
  const overview = instance.instanceData.overview;
  const hasImage = Boolean(getPublicUrl(overview?.heroImage));
  const steward = instance.steward;
  const stewardSlug = canLinkToProfile ? steward?.slug : undefined;
  const canEditDraft = canManage && status === 'draft';

  const stewardAvatar = steward ? (
    <ProfileAvatar
      name={steward.name}
      {...getAvatarImageProps(getPublicUrl(steward.avatarImage?.name))}
      alt=""
      size="sm"
    />
  ) : null;
  // A draft's menu draws the avatar beside the name, so a new choice shows both while it saves.
  const isStewardMenu = canEditDraft && Boolean(steward);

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
    canEditDraft && !steward ? (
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
      {canManage ? (
        <ProcessAdminBanner
          slug={slug}
          instanceId={instance.id}
          heroImagePath={overview?.heroImage}
        />
      ) : null}
      <div className="mx-auto flex w-full max-w-160 flex-col items-center px-4 pt-16 pb-8 md:px-6 md:pb-16">
        <DecisionHero
          title={name}
          titleSlot={
            canEditDraft ? (
              <Suspense
                fallback={
                  <DecisionHeroTitle title={name} hasImage={hasImage} />
                }
              >
                <ProcessAdminTitle
                  slug={slug}
                  instanceId={instance.id}
                  name={name}
                  hasImage={hasImage}
                />
              </Suspense>
            ) : undefined
          }
          hasImage={hasImage}
          showTranslateLink={false}
          className="w-full gap-3"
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
