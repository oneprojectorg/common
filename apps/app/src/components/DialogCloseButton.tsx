'use client';

import { Button } from '@op/sense/Button';
import { DialogClose } from '@op/sense/Dialog';
import { LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/** The built-in close button's label is not translated, so this one replaces it. */
export function DialogCloseButton() {
  const t = useTranslations();

  return (
    <DialogClose
      render={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('Close')}
          className="fixed end-4 top-4 z-20 opacity-70 hover:bg-transparent hover:opacity-100 sm:absolute"
        />
      }
    >
      <LuX aria-hidden />
    </DialogClose>
  );
}
