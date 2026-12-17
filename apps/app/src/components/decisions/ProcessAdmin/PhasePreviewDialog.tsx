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
import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';
import { LuEye } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** The width of the form on the page where it is filled in, so fields wrap the same. */
const FORM_WIDTHS = {
  proposal: 'w-136',
  review: 'w-120',
} as const;

/** The Preview link on a phase's setup card and the dialog it opens. */
export function PhasePreviewDialog({
  title,
  description,
  formWidth,
  children,
}: {
  title: string;
  description: string;
  formWidth: keyof typeof FORM_WIDTHS;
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
      <DialogContent className="overflow-hidden sm:max-h-5/6 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto bg-muted p-6">
          <Card className="mx-auto w-fit max-w-full">
            <CardContent>
              <div className={cn('max-w-full', FORM_WIDTHS[formWidth])}>
                {children}
              </div>
            </CardContent>
          </Card>
        </div>
      </DialogContent>
    </Dialog>
  );
}
