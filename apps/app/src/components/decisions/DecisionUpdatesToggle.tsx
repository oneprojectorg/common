'use client';

import { Button } from '@op/sense/Button';
import { MegaphoneIcon } from '@op/sense/icons';
import { useQueryState } from 'nuqs';

import { useTranslations } from '@/lib/i18n';

import { panelStateParser } from './panelState';

/** Opens and closes the updates side panel. Reads `?panel=` through nuqs, so render it inside a Suspense boundary. */
export const DecisionUpdatesToggle = () => {
  const t = useTranslations('decisions');
  const [panel, setPanel] = useQueryState('panel', panelStateParser);
  const isOpen = panel !== null;

  return (
    <Button
      variant="outline"
      size="icon"
      onClick={() => setPanel(isOpen ? null : 'updates')}
      aria-label={t('toggleUpdatesPanelLabel')}
      aria-pressed={isOpen}
      className={isOpen ? 'bg-accent text-primary' : 'text-foreground'}
    >
      <MegaphoneIcon className="size-4 stroke-[1.5]" />
    </Button>
  );
};
