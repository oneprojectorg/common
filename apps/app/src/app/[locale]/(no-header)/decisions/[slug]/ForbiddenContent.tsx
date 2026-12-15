'use client';

import { getLoginHref } from '@/utils/getLoginHref';
import { trpc } from '@op/api/client';
import { EntityType } from '@op/api/encoders';
import { useAuthUser } from '@op/hooks';
import { Button } from '@op/sense/Button';
import { Header1, Header2 } from '@op/sense/Header';
import { toast } from '@op/sense/Toast';
import {
  redirect,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import { Suspense } from 'react';

import { useTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import ErrorBoundary from '@/components/ErrorBoundary';
import { DecisionInvitesSkeleton } from '@/components/Onboarding/DecisionInvitesSkeleton';
import { DecisionInviteCard } from '@/components/decisions/DecisionInviteCard';
import { FormContainer } from '@/components/form/FormContainer';

const NoAccessMessage = () => {
  const t = useTranslations();

  return (
    <div className="flex size-full flex-col items-center justify-center gap-4 p-6 text-center">
      <Header1>{t('shell.noAccessTitle')}</Header1>
      <p className="text-muted-foreground">{t('shell.noAccessHint')}</p>
      <ButtonLink href="/">{t('shell.goToCommonAction')}</ButtonLink>
    </div>
  );
};

const ForbiddenWithInviteCheck = () => {
  const t = useTranslations();
  const { slug } = useParams<{ slug: string }>();

  const [invites] = trpc.account.listUserInvites.useSuspenseQuery(
    {
      entityType: EntityType.DECISION,
      pending: true,
    },
    {
      staleTime: 0,
      refetchOnMount: 'always',
    },
  );

  const acceptInvite = trpc.profile.acceptInvite.useMutation({
    onSuccess: () => {
      window.location.reload();
    },
    onError: () => {
      toast.error(t('decisions.acceptInvitesError'));
    },
  });

  const declineInvite = trpc.profile.declineInvite.useMutation({
    onSuccess: () => {
      window.location.href = '/';
    },
    onError: () => {
      toast.error(t('decisions.declineInviteError'));
    },
  });

  const matchingInvite = invites.find(
    (invite) => invite.profile?.slug === slug,
  );

  if (!matchingInvite) {
    return <NoAccessMessage />;
  }

  const steward = matchingInvite.profile?.processInstance?.steward;

  return (
    <div className="flex size-full flex-col items-center justify-center p-6">
      <div className="flex w-full max-w-lg flex-col justify-center">
        <FormContainer className="gap-6">
          <div className="flex flex-col gap-2 text-center">
            <Header1 className="text-headline">
              {t('decisions.joinProcessHeading', {
                processInstanceName: matchingInvite.profile?.name,
              })}
            </Header1>
            <Header2 className="font-sans text-base text-muted-foreground">
              {t('decisions.stewardedByDescription', {
                stewardName: steward?.name ?? '',
              })}
            </Header2>
          </div>

          <DecisionInviteCard
            invite={matchingInvite}
            onDecline={() =>
              declineInvite.mutate({ inviteId: matchingInvite.id })
            }
            isAccepting={acceptInvite.isPending}
            isDeclining={declineInvite.isPending}
            showDecline={false}
          />

          <div className="flex flex-col items-center gap-2">
            <Button
              className="w-full"
              onClick={() =>
                acceptInvite.mutate({ inviteId: matchingInvite.id })
              }
              disabled={acceptInvite.isPending || declineInvite.isPending}
              loading={acceptInvite.isPending}
            >
              {t('Accept')}
            </Button>
            <Button
              variant="link"
              size="inline"
              className="text-sm font-normal text-primary underline hover:text-primary/80"
              onClick={() =>
                declineInvite.mutate({ inviteId: matchingInvite.id })
              }
              disabled={acceptInvite.isPending || declineInvite.isPending}
              loading={declineInvite.isPending}
            >
              {t('decisions.declineInviteAction')}
            </Button>
          </div>
        </FormContainer>
      </div>
    </div>
  );
};

export const ForbiddenContent = () => {
  return (
    <Suspense fallback={<ForbiddenSkeleton />}>
      <SignInOrForbidden />
    </Suspense>
  );
};

// Covers refusals thrown in the browser, which the server-side login redirect never sees.
const SignInOrForbidden = () => {
  const authUser = useAuthUser();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  if (authUser.isPending) {
    return <ForbiddenSkeleton />;
  }

  const user = authUser.data?.user;
  if (!authUser.isError && (!user || user.is_anonymous)) {
    const search = searchParams.toString();
    redirect(
      getLoginHref({
        attempted: search ? `${pathname}?${search}` : pathname,
        linkMode: user?.is_anonymous === true,
      }),
    );
  }

  // The error boundary sits below the redirect: it would otherwise catch it.
  return (
    <ErrorBoundary fallback={<NoAccessMessage />}>
      <Suspense fallback={<ForbiddenSkeleton />}>
        <ForbiddenWithInviteCheck />
      </Suspense>
    </ErrorBoundary>
  );
};

const ForbiddenSkeleton = () => (
  <div className="flex size-full flex-col items-center justify-center">
    <DecisionInvitesSkeleton />
  </div>
);
