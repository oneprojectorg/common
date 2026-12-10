'use client';

import { Button } from '@op/sense/Button';
import { useState } from 'react';
import { LuUserPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { InviteUserModal } from '@/components/InviteUserModal';

/**
 * On an organization's own profile page: opens the invite modal on its
 * add-to-my-organization tab.
 */
export const InviteMembersButton = () => {
  const t = useTranslations('profile');
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        className="min-w-full sm:min-w-fit"
        onClick={() => setIsOpen(true)}
      >
        <LuUserPlus className="size-4" />
        {t('inviteMembersAction')}
      </Button>
      <InviteUserModal
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        initialTab="existing"
      />
    </>
  );
};
