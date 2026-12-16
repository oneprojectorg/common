'use client';

import { Button } from '@op/sense/Button';
import { Card, CardContent } from '@op/sense/Card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@op/sense/Dialog';
import type { ReactNode } from 'react';
import { LuEye } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/**
 * The Preview link on a phase's setup card and the dialog it opens: a form as
 * the person filling it in will see it, on a card over a muted ground so it
 * reads as the thing being previewed rather than part of the dialog.
 */
export function PhasePreviewDialog({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  /** The previewed form, rendered inside the card. */
  children: ReactNode;
}) {
  const t = useTranslations('decisions.processAdmin');

  return (
    <Dialog>
      <DialogTrigger
        render={<Button variant="link" size="inline" className="text-label" />}
      >
        <LuEye className="size-3.5" aria-hidden />
        {t('phasePreview')}
      </DialogTrigger>
      <DialogContent className="overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto bg-muted p-6">
          <Card>
            <CardContent>{children}</CardContent>
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}
