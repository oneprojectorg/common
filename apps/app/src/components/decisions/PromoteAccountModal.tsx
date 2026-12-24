'use client';

import { useUser } from '@/utils/UserProvider';
import { getLoginHref } from '@/utils/getLoginHref';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent } from '@op/sense/Dialog';
import { Header2 } from '@op/sense/Header';
import { CheckIcon } from '@op/sense/icons';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { LuUserRoundMinus, LuUserRoundPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { PolicyConsentField } from '../PolicyConsent';

/**
 * Promote an anonymous visitor to a full account. Shown when `?promote=1` is on
 * the URL (set by ProposalEditor after an anon visitor submits their idea).
 *
 * "Create account" / "Log in" route to `/login?link=1`, which *links* an email
 * identity onto the anon user (keeping their idea) rather than creating a new
 * account. See LinkAccountPanel.
 */

export const PromoteAccountModal = () => {
  const { user } = useUser();
  const [promote, setPromote] = useQueryState('promote');
  // The just-submitted proposal's profileId, so we can return the visitor to
  // their own idea (the proposal view) after they finish creating an account.
  const [proposalId] = useQueryState('proposal');

  // Only anonymous sign-ins can be promoted; a full account has nothing to
  // upgrade. (`isAnonymous` is session-derived, same as onboarding.ts.)
  const isAnonymous = Boolean(user?.isAnonymous);
  const isOpen = isAnonymous && promote === '1';

  const close = () => {
    void setPromote(null);
  };

  return (
    <Dialog open={isOpen}>
      <DialogContent
        showCloseButton={false}
        className="justify-center sm:max-w-lg"
      >
        <PromoteAccountModalContent
          onContinueAsGuest={close}
          proposalId={proposalId}
        />
      </DialogContent>
    </Dialog>
  );
};

const PromoteAccountModalContent = ({
  onContinueAsGuest,
  proposalId,
}: {
  onContinueAsGuest: () => void;
  proposalId: string | null;
}) => {
  const t = useTranslations();
  const [agreed, setAgreed] = useState(false);

  // Login in link mode, returning to the proposal once linked (falls back to the
  // decision page).
  //
  // TODO(anon-upgrade): "Create account" and "Log in" share this link-mode entry.
  // An existing full account can't be linked, so that user hits the raw Supabase
  // collision error in LinkAccountPanel — route "Log in" to /login and handle the
  // abandoned anon draft.
  const goToLogin = () => {
    // Proposal routes hang off /decisions/[slug], not the /current page.
    const base = window.location.pathname
      .replace(/\/+$/, '')
      .replace(/\/current$/, '');
    const redirect = proposalId ? `${base}/proposal/${proposalId}` : base;
    window.location.assign(
      getLoginHref({ attempted: redirect, linkMode: true }),
    );
  };

  return (
    <div className="flex flex-col gap-6 p-8 sm:px-12 sm:pt-12">
      <div className="flex flex-col items-center gap-4 text-center">
        <CheckIcon />
        <div className="flex flex-col gap-2">
          <Header2>{t('decisions.promoteAccountSubmittedTitle')}</Header2>
          <p className="text-base">{t('decisions.promoteAccountTitle')}</p>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-white p-4 text-start">
          <div className="flex items-center gap-1">
            <LuUserRoundMinus className="size-4 text-foreground" aria-hidden />
            <span className="font-serif text-label">
              {t('auth.guestOptionHeading')}
            </span>
          </div>
          <p className="text-base">{t('decisions.promoteAccountAnonymity')}</p>
          {/* TODO(anon-upgrade): this checkbox only gates the button; ToS/privacy
              acceptance isn't persisted for the anon account. Pending team
              decision on what accepting terms means for an anonymous user. */}
          <PolicyConsentField checked={agreed} onCheckedChange={setAgreed} />
          <Button
            variant="outline"
            className="w-full"
            disabled={!agreed}
            onClick={onContinueAsGuest}
          >
            {t('auth.continueAsGuestAction')}
          </Button>
        </section>

        <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted p-4 text-start">
          <div className="flex items-center gap-1">
            <LuUserRoundPlus className="size-4 text-foreground" aria-hidden />
            <span className="font-serif text-label">
              {t('auth.accountOptionHeading')}
            </span>
          </div>
          <p className="text-base">{t('decisions.promoteAccountBenefits')}</p>
          <Button className="w-full" onClick={goToLogin}>
            {t('auth.createAccountAction')}
          </Button>
        </section>
      </div>

      {/* TODO(anon-upgrade): restore "Already have an account? Log in" once we
          support linking an email that already belongs to a full account. */}
    </div>
  );
};
