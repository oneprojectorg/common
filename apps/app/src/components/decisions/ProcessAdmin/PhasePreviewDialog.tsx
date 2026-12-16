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

/**
 * How wide the previewed form is where it is really filled in, so its fields
 * wrap where they will for the person filling them.
 *
 * - `proposal`: the proposal editor's column (`ProposalEditor`, `max-w-136`)
 * - `review`: the review pane, half of `ReviewLayout`'s `max-w-6xl` split
 *   less `SplitPane`'s `sm:p-12`, so about 480px
 */
const FORM_WIDTHS = {
  proposal: 'w-136',
  review: 'w-120',
} as const;

/**
 * The Preview link on a phase's setup card and the dialog it opens: a form as
 * the person filling it in will see it, on a card over a muted ground so it
 * reads as the thing being previewed rather than part of the dialog.
 */
export function PhasePreviewDialog({
  title,
  description,
  formWidth,
  children,
}: {
  title: string;
  description: string;
  /** Which page the form is filled in on, which sets its width. */
  formWidth: keyof typeof FORM_WIDTHS;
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
      <DialogContent className="overflow-hidden sm:max-h-5/6 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto bg-muted p-6">
          {/* The card hugs the form at its real width, and gives way on a
              narrow screen. */}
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
