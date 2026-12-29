'use client';

import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { trpc } from '@op/api/client';
import { Suspense } from 'react';

import { Link, useTranslations } from '@/lib/i18n';

import { PROJECTS_FEATURE_FLAG } from '../featureFlag';
import { ORGANIZATION_PROJECTS_TAB } from './OrganizationProjectsTab';
import { getOrganizationProjectsSummaryInput } from './organizationProjectsInput';

interface OrganizationProjectsHeroLinkProps {
  /** The organization's profile. */
  profileId: string;
  slug: string;
  className?: string;
}

/**
 * "N projects" in the meta line of an organization's hero, a link to its
 * Projects tab. Renders nothing while the projects flag is off.
 */
export const OrganizationProjectsHeroLink = (
  props: OrganizationProjectsHeroLinkProps,
) => {
  const isEnabled = useFeatureFlag(PROJECTS_FEATURE_FLAG);

  if (!isEnabled) {
    return null;
  }

  return (
    <APIErrorBoundary fallbacks={{ default: () => null }}>
      <Suspense fallback={null}>
        <OrganizationProjectsHeroLinkSuspense {...props} />
      </Suspense>
    </APIErrorBoundary>
  );
};

const OrganizationProjectsHeroLinkSuspense = ({
  profileId,
  slug,
  className,
}: OrganizationProjectsHeroLinkProps) => {
  const t = useTranslations('projects.organization');
  const [{ total }] = trpc.projects.list.useSuspenseQuery(
    getOrganizationProjectsSummaryInput(profileId),
  );

  return (
    <>
      <span aria-hidden="true">•</span>
      <Link
        href={`/org/${slug}?tab=${ORGANIZATION_PROJECTS_TAB}`}
        className={className}
      >
        {t('projectCount', { count: total })}
      </Link>
    </>
  );
};
