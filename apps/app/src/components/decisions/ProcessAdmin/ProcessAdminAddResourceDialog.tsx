'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@op/sense/Dialog';
import type { ComponentProps } from 'react';

import { useTranslations } from '@/lib/i18n';

import { AddResourceForms } from '@/components/Resources/AddResourcePanel';

export function ProcessAdminAddResourceDialog({
  profileId,
  open,
  onOpenChange,
  onAdded,
  finalFocus,
}: {
  profileId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
  finalFocus: ComponentProps<typeof DialogContent>['finalFocus'];
}) {
  const t = useTranslations('resources');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{t('addPanelTitle')}</DialogTitle>
        </DialogHeader>
        <AddResourceForms
          profileId={profileId}
          onClose={() => onOpenChange(false)}
          onAdded={onAdded}
        />
      </DialogContent>
    </Dialog>
  );
}
